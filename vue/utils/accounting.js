// Minimal accounting utilities for Phase A (read-only + Accept.AI)
// Extracted / simplified from legacy data-handler & render-engine logic.

export function safeJsonParse(input, fallback) {
  if (input == null) return fallback;
  if (typeof input === 'object') return input; // already object/array
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim();
  if (!trimmed) return fallback;
  if (trimmed === '[object Object]') return fallback; // legacy corruption case
  try { return JSON.parse(trimmed); } catch { return fallback; }
}

export function formatAccountingDisplay(raw) {
  if (!raw) return '';
  let m = String(raw).match(/^\s*\[(\d+)]/);
  if (m) return m[1];
  m = String(raw).match(/^\s*(\d{3,})/);
  return m ? m[1] : String(raw).trim();
}

export function formatAsNegativeAmount(amount) {
  if (amount == null) return '';
  const s = String(amount).trim();
  if (!s) return '';
  const cleaned = s.replace(/^-+/, '');
  if (cleaned === '0' || cleaned === '0.00') return cleaned;
  return '-' + cleaned;
}

// Build radio options list (primary + semantic tokens) replicating skip-UNMAPPED logic.
export function buildAccountingOptions(primaryRaw, semanticRaw) {
  const options = [];
  const parseToken = (raw) => {
    const OPTION_REGEX = /^\s*(\[(?<code>[^\]]+)]-\[(?<name>[^\]]+)])(?<extra>\([^)]*\))?/;
    const m = raw.match(OPTION_REGEX);
    if (m && m.groups) {
      const base = m[1];
      const extra = m.groups.extra || '';
      const extraClean = extra.replace(/^\(/,'').replace(/\)$/,'');
      return {
        code: m.groups.code || '',
        name: m.groups.name || '',
        base,
        extra,
        extraClean,
        displayFull: base + extra,
        displayBase: base,
        raw
      };
    }
    const trimmed = raw.trim();
    return { code: '', name: '', base: trimmed, extra: '', extraClean: '', displayFull: trimmed, displayBase: trimmed, raw: trimmed };
  };
  if (primaryRaw) options.push({ kind: 'primary', ...parseToken(primaryRaw) });
  if (semanticRaw) {
    semanticRaw.split(/,\s*/).filter(Boolean).forEach(tok => {
      options.push({ kind: 'semantic', ...parseToken(tok) });
    });
  }
  if (!options.length) options.push({ kind: 'primary', code: '', name: '', base: '', extra:'', extraClean:'', displayFull: '(No AI coding)', displayBase: '(No AI coding)', raw: '(No AI coding)' });
  const shouldSkip = (opt) => {
    // 检查是否符合 [任何内容]-[任何内容] 格式
    const formatRegex = /^\[.*\]-\[.*\]$/;
    return !formatRegex.test(opt.raw || '');
  };
  let selectedIndex = 0;
  if (options.length > 1 && shouldSkip(options[0])) {
    const altIdx = options.findIndex((o,i) => i>0 && !shouldSkip(o));
    if (altIdx > 0) selectedIndex = altIdx;
  }
  return { options, selectedIndex };
}

// Merge v2 accounting + by_user (Phase A subset – no timers/manual editing logic here)
export function mergeAccountingData(invoice) {
  console.log('[DEBUG MERGE] invoice_id:', invoice?.invoice_id);
  const v2src = invoice?.llm_itemlist_accounting_mapping_response_v2 || invoice?.llm_itemlist_accounting_mapping_response;
  console.log('[DEBUG MERGE] v2src type:', typeof v2src, 'length:', v2src?.length);
  console.log('[DEBUG MERGE] v2src preview:', v2src?.substring(0, 200));
  
  const v2 = safeJsonParse(v2src, []);
  console.log('[DEBUG MERGE] v2 parsed:', Array.isArray(v2), 'length:', v2?.length);
  console.log('[DEBUG MERGE] v2 items:', v2);
  
  // 诊断重复的InvoiceItemIndex
  const indexCounts = new Map();
  v2.forEach(item => {
    const idx = item.InvoiceItemIndex;
    indexCounts.set(idx, (indexCounts.get(idx) || 0) + 1);
  });
  
  const duplicates = Array.from(indexCounts.entries()).filter(([idx, count]) => count > 1);
  if (duplicates.length > 0) {
    console.warn('[DEBUG MERGE] ⚠️ 发现重复的InvoiceItemIndex:', duplicates);
  } else {
    console.log('[DEBUG MERGE] ✅ 所有InvoiceItemIndex都是唯一的');
  }
  
  const byUserRaw = invoice?.llm_itemlist_accounting_mapping_response_by_user;
  const byUserObj = safeJsonParse(byUserRaw, {});
  const content = Array.isArray(byUserObj?.content) ? byUserObj.content : [];
  const userMap = new Map();
  content.forEach((entry, userIndex) => {
    const lr = entry?.llm_response_by_user;
    if (!lr) return;
    const idx = lr.InvoiceItemIndex;
    if (!idx) return;
    
    // 使用复合键：idx + userIndex 以处理重复的InvoiceItemIndex
    const compositeKey = `${idx}_${userIndex}`;
    userMap.set(compositeKey, { userData: lr, originalIndex: userIndex });
    
    // 同时保持简单键作为后备（取最后一个）
    userMap.set(idx, lr);
  });
  // 辅助函数：解析索引值，提取v2值（类型安全版本）
  function parseIndexValue(indexStr) {
    // 处理各种输入类型
    if (indexStr === null || indexStr === undefined) return null;
    
    // 转换为字符串进行处理
    const str = String(indexStr);
    if (!str || str === 'null' || str === 'undefined') return null;
    
    // 解析 [v2] 格式
    const match = str.match(/^\[([^\]]+)\]/);
    return match ? match[1] : str;
  }

  const merged = [];
  v2.forEach((item, index) => {
    console.log(`[DEBUG MERGE] Processing item[${index}]:`, item);
    const idx = item.InvoiceItemIndex;
    const idx_v2 = item.InvoiceItemIndex_v2;
    console.log(`[DEBUG MERGE] item[${index}] InvoiceItemIndex:`, idx, 'InvoiceItemIndex_v2:', idx_v2);
    
    // 尝试精确匹配：使用复合键和项目名称匹配
    let user = null;
    const itemName = item.InvoiceItemName || '';
    
    // 方法1: 优先通过 v2 索引匹配
    if (idx_v2 && !user) {
      console.log(`[DEBUG MERGE] 尝试 v2 索引匹配: ${idx_v2}`);
      for (let userIndex = 0; userIndex < content.length; userIndex++) {
        const entry = content[userIndex];
        const userData = entry?.llm_response_by_user;
        if (!userData) continue;
        
        const userIndexRaw = userData.InvoiceItemIndex;
        const parsedUserIndex = parseIndexValue(userIndexRaw);
        
        console.log(`[DEBUG MERGE] 比较 userIndex[${userIndex}]: userIndexRaw="${userIndexRaw}", parsedUserIndex="${parsedUserIndex}", target v2="${idx_v2}"`);
        
        if (parsedUserIndex === idx_v2) {
          const userItemName = userData.InvoiceItemName || userData['InvoiceItemName(User)'] || '';
          console.log(`[DEBUG MERGE] v2索引匹配成功！检查名称匹配: user="${userItemName}", item="${itemName}"`);
          
          // 如果名称也匹配，优先选择
          if (userItemName && itemName && userItemName.trim() === itemName.trim()) {
            user = { ...userData };
            console.log(`[DEBUG MERGE] ✅ v2索引+名称完全匹配 for item[${index}]`);
            break;
          } else if (!user) {
            // 如果只有索引匹配，作为备选
            user = { ...userData };
            console.log(`[DEBUG MERGE] 💡 v2索引匹配(备选) for item[${index}]`);
          }
        }
      }
    }
    
    // 方法2: 如果v2索引匹配失败，尝试原始索引匹配
    if (!user && idx) {
      console.log(`[DEBUG MERGE] 尝试原始索引匹配: ${idx}`);
      for (let userIndex = 0; userIndex < content.length; userIndex++) {
        const compositeKey = `${idx}_${userIndex}`;
        const userEntry = userMap.get(compositeKey);
        
        if (userEntry && userEntry.userData) {
          const userData = userEntry.userData;
          const userItemName = userData.InvoiceItemName || userData['InvoiceItemName(User)'] || '';
          
          // 优先匹配：InvoiceItemIndex + InvoiceItemName
          if (userItemName && itemName && userItemName.trim() === itemName.trim()) {
            user = { ...userData }; // 🔥 创建独立副本，避免引用共享
            console.log(`[DEBUG MERGE] Found exact match for item[${index}] using composite key and name match`);
            break;
          }
          
          // 如果没有名称匹配，但索引匹配且是第一个候选，作为备选
          if (!user && userIndex === index) {
            user = { ...userData }; // 🔥 创建独立副本，避免引用共享
            console.log(`[DEBUG MERGE] Using position-based match for item[${index}]`);
          }
        }
      }
    }
    
    // 方法3: 如果精确匹配失败，使用简单索引匹配作为后备
    if (!user && idx) {
      const fallbackUser = userMap.get(idx);
      user = fallbackUser ? { ...fallbackUser } : null; // 🔥 创建独立副本，避免引用共享
      console.log(`[DEBUG MERGE] Fallback to simple index match for item[${index}]`);
    }
    
    const mergedItem = {
      ...item,
      llm_response_by_user: user || null
    };
    console.log(`[DEBUG MERGE] Merged item[${index}]:`, {
      原始索引: idx,
      v2索引: idx_v2, 
      项目名称: itemName,
      匹配到用户数据: !!user,
      用户数据预览: user ? {
        InvoiceItemIndex: user.InvoiceItemIndex,
        'InvoiceItemAmount(User)': user['InvoiceItemAmount(User)'],
        'accounting.Accounting_Item_No.(User)': user['accounting.Accounting_Item_No.(User)'],
        'Description(User)': user['Description(User)']
      } : null
    });
    merged.push(mergedItem);
  });
  // Append manual rows (User.Add_) that are not in v2
  content.forEach(entry => {
    const lr = entry.llm_response_by_user;
    if (!lr) return;
    if (/^User\.Add_/i.test(lr.InvoiceItemIndex)) {
      merged.push({
        InvoiceItemIndex: lr.InvoiceItemIndex,
        InvoiceItemName: lr.InvoiceItemName || '',
        InvoiceItemAmount: lr.InvoiceItemAmount || '',
        llm_response_by_user: lr,
        isNewRow: true
      });
    }
  });
  console.log('[DEBUG MERGE] Final merged rows:', merged.length, merged);
  return { rows: merged, byUserObj };
}

export function calculateAmountTotal(rows) {
  return rows.reduce((acc, item) => {
    const amt = item.InvoiceItemAmount || item['InvoiceItemAmount(Pre-tax)'] || (item.input && item.input.InvoiceItemAmount) || 0;
    const num = parseFloat(String(amt).replace(/[^0-9.-]/g,'')) || 0;
    return acc + num;
  }, 0);
}

// 计算new_additions的总金额（增强版：返回详细信息）
function calculateNewAdditionsAmount(userStore, isTaxBased = false) {
  const newAdditions = userStore?.new_additions;
  if (!newAdditions || !Array.isArray(newAdditions)) {
    return { total: 0, details: [], summary: '' };
  }
  
  let total = 0;
  const details = [];
  
  newAdditions.forEach((addition, index) => {
    if (isTaxBased) {
      // 税金模式：Post-tax - Tax
      const postTax = parseFloat(addition["InvoiceTotalAmount(Post-tax)"] || 0);
      const tax = parseFloat(addition["InvoiceTotalTaxAmount"] || 0);
      const additionCalc = postTax - tax;
      total += additionCalc;
      
      details.push({
        index,
        postTax,
        tax,
        calculation: additionCalc,
        display: `(Add Invoice Total Amount(Post-tax)(${postTax}) - Add Invoice Total Tax Amount(${tax}))`
      });
      console.log(`[NEW_ADDITIONS] Addition[${index}] tax-based: ${postTax} - ${tax} = ${additionCalc}`);
    } else {
      // 普通模式：InvoiceTotalAmount
      const amount = parseFloat(addition["InvoiceTotalAmount"] || 0);
      total += amount;
      
      details.push({
        index,
        amount,
        calculation: amount,
        display: `Add_InvoiceTotalAmount(${amount})`
      });
      console.log(`[NEW_ADDITIONS] Addition[${index}] amount: ${amount}`);
    }
  });
  
  // 生成汇总显示文本
  const summary = details.map(d => d.display).join(' + ');
  
  console.log(`[NEW_ADDITIONS] Total (${isTaxBased ? 'tax-based' : 'amount'}): ${total}`);
  console.log(`[NEW_ADDITIONS] Summary: ${summary}`);
  
  return { total, details, summary };
}

export function computeAmountComparison(invoice, rows) {
  // Extract AI storecode amounts
  const aiStore = safeJsonParse(invoice?.llm_storecode_response_v2, null);
  const getValue = (k) => aiStore?.[k]?.value || aiStore?.[k]?.value_by_user || '';
  const totalAmount = getValue('InvoiceTotalAmount') || getValue('Invoice Total Amount');
  const totalTax = getValue('InvoiceTotalTaxAmount') || getValue('Invoice Total Tax Amount');
  const totalPost = getValue('InvoiceTotalAmount(Post-tax)') || getValue('Invoice Total Amount(Post-tax)');
  
  // Extract User storecode amounts
  const userStore = safeJsonParse(invoice?.llm_storecode_response_by_user, null);
  // console.log('[DEBUG USER STORE] userStore:', userStore);
  const getUserValue = (k) => userStore?.[k]?.value_by_user || '';
  
  // 🎯 计算包含new_additions的用户金额
  const baseUserTotalAmount = getUserValue('InvoiceTotalAmount') || getUserValue('Invoice Total Amount');
  const baseUserTotalTax = getUserValue('InvoiceTotalTaxAmount') || getUserValue('Invoice Total Tax Amount');
  const baseUserTotalPost = getUserValue('InvoiceTotalAmount(Post-tax)') || getUserValue('Invoice Total Amount(Post-tax)');
  
  // 🎯 计算new_additions的贡献（获取详细信息）
  const additionsData = calculateNewAdditionsAmount(userStore, false);
  const additionsTaxData = calculateNewAdditionsAmount(userStore, true);
  
  const additionsAmount = additionsData.total;
  const additionsTaxAmount = additionsTaxData.total;
  
  // 合并主数据和new_additions
  const userTotalAmount = (parseFloat(baseUserTotalAmount || 0) + additionsAmount) || '';
  const userTotalTax = baseUserTotalTax; // 税金字段保持原值用于显示
  const userTotalPost = baseUserTotalPost; // Post-tax字段保持原值用于显示
  
  // console.log('[DEBUG USER VALUES] base amounts:', { baseUserTotalAmount, baseUserTotalTax, baseUserTotalPost });
  // console.log('[DEBUG USER VALUES] additions:', { additionsAmount, additionsTaxAmount });
  // console.log('[DEBUG USER VALUES] additions details:', { additionsData, additionsTaxData });
  // console.log('[DEBUG USER VALUES] final userTotalAmount:', userTotalAmount);
  
  const sum = calculateAmountTotal(rows);
  const parseNum = (s) => parseFloat(String(s).replace(/[^0-9.-]/g,'')) || 0;
  
  // Calculate User amount total from invoice.llm_itemlist_accounting_mapping_response_by_user.content
  let userSum = 0;
  const byUserRaw = invoice.llm_itemlist_accounting_mapping_response_by_user;
  // console.log('[DEBUG USER] byUserRaw:', byUserRaw);
  
  const byUserObj = safeJsonParse(byUserRaw, { content: [] });
  // console.log('[DEBUG USER] byUserObj:', byUserObj);
  
  const userContent = byUserObj.content || [];
  // console.log('[DEBUG USER] userContent length:', userContent.length);
  
  userContent.forEach((entry, index) => {
    const lr = entry.llm_response_by_user;
    // console.log(`[DEBUG USER] entry[${index}]:`, entry);
    // console.log(`[DEBUG USER] lr[${index}]:`, lr);
    
    if (lr) {
      const userAccounting = lr['accounting.Accounting_Item_No.(User)'];
      const userAmount = lr['InvoiceItemAmount(User)'];
      // console.log(`[DEBUG USER] entry[${index}] - accounting:`, userAccounting, 'amount:', userAmount);
      
      // 排除包含600000的行
      if (!userAccounting || !userAccounting.includes('600000')) {
        const parsedAmount = parseFloat(userAmount || 0);
        // console.log(`[DEBUG USER] entry[${index}] - INCLUDED, parsed amount:`, parsedAmount);
        userSum += parsedAmount;
      } else {
        console.log(`[DEBUG USER] entry[${index}] - EXCLUDED (contains 600000)`);
      }
    }
  });
  
  // console.log('[DEBUG USER] Final userSum:', userSum);
  
  // Helper function to generate comparison text
  function generateComparisonText(isUser, isMatch, isTaxBased, values) {
    const { totalAmount, totalPost, totalTax, calc, sum, userSum, baseAmount, additionsAmount, basePost, baseTax, additionsData } = values;
    const prefix = isMatch ? '[Verified Match✅]' : '[Discrepancy Detected ❌]';
    const itemType = isUser ? 'user-confirmed items' : 'extracted items';
    const actualSum = isUser ? userSum : sum;

    
    // 计算gap时处理Null值
    const extractedValue = isTaxBased ? calc : (totalAmount === 'Null' ? 0 : parseNum(totalAmount));
    const gap = isMatch ? '' : ` . Gap: ${Math.abs(extractedValue - actualSum).toFixed(2)}`;
    
    if (isTaxBased) {
      if (isUser && additionsAmount !== 0 && additionsData && additionsData.summary) {
        // 🎯 用户税金模式且有new_additions的详细显示（强制换行在+号前）
        // console.log('[DEBUG COMPARISON TEXT] 🎯 进入税金+additions模式');
        const displayPost = basePost || 'Null';
        const displayTax = baseTax || 'Null';
        const baseCalcText = `(Invoice Total Amount(Post-tax)(${displayPost}) - Invoice Total Tax Amount(${displayTax}))`;
        
        // 🎯 强制在 + 号前换行，避免Review按钮居中问题（使用<br>标签）
        const resultText = `${prefix} Invoice total extracted: ${calc.toFixed(2)} is based on [${baseCalcText}<br>+ ${additionsData.summary}], Sum of ${itemType}: ${actualSum.toFixed(2)}${gap}${isMatch ? '.' : ''}`;
        return resultText;
      } else {
        
        // 🎯 原有税金模式显示（不换行）
        const displayPost = totalPost || 'Null';
        const displayTax = totalTax || 'Null';
        const resultText = `${prefix} Invoice total extracted: ${calc.toFixed(2)} is based on [Invoice Total Amount(Post-tax)(${displayPost}) - Invoice Total Tax Amount(${displayTax})], Sum of ${itemType}: ${actualSum.toFixed(2)}${gap}${isMatch ? '.' : ''}`;
        // console.log('[DEBUG COMPARISON TEXT] 普通税金模式结果:', JSON.stringify(resultText));
        return resultText;
      }
    } else {
      if (isUser && additionsAmount !== 0 && additionsData && additionsData.summary) {
        // 🎯 用户普通模式且有new_additions的详细显示（不换行）
        const displayBase = baseAmount === 'Null' ? 'Null' : baseAmount;
        return `${prefix} Invoice total extracted: ${totalAmount} (${displayBase} + ${additionsAmount.toFixed(2)} from additions), Sum of ${itemType}: ${actualSum.toFixed(2)}${gap}${isMatch ? '.' : ''}`;
      } else {
        // 🎯 原有普通模式显示（不换行）
        const displayAmount = totalAmount === 'Null' ? 'Null' : totalAmount;
        return `${prefix} Invoice total extracted: ${displayAmount}, Sum of ${itemType}: ${actualSum.toFixed(2)}${gap}${isMatch ? '.' : ''}`;
      }
    }
  }

  // AI comparison logic
  let aiComparisonText = '';
  let aiMatch = false;
  let calc = 0;
  
  if (totalAmount) {
    const ta = parseNum(totalAmount);
    aiMatch = Math.abs(Math.abs(ta) - Math.abs(sum)) < 0.01;
    aiComparisonText = generateComparisonText(false, aiMatch, false, { totalAmount, sum, userSum });
  } else if (totalPost && totalTax) {
    const post = parseNum(totalPost); const tax = parseNum(totalTax); calc = post - tax;
    aiMatch = Math.abs(Math.abs(calc) - Math.abs(sum)) < 0.01;
    aiComparisonText = generateComparisonText(false, aiMatch, true, { totalPost, totalTax, calc, sum, userSum });
  } else {
    // 处理无金额数据的情况 - 使用占位符而不是返回unavailable
    aiMatch = false; // 无金额数据时总是标记为不匹配
    aiComparisonText = generateComparisonText(false, false, false, { 
      totalAmount: 'Null', 
      sum, 
      userSum 
    });
  }
  
  // User comparison logic (使用用户确认的数据，包含new_additions)
  let userComparisonText = '';
  let userMatch = false;
  
  if (userTotalAmount) {
    const ta = parseNum(userTotalAmount);
    userMatch = Math.abs(Math.abs(ta) - Math.abs(userSum)) < 0.01;
    userComparisonText = generateComparisonText(true, userMatch, false, { 
      totalAmount: userTotalAmount, 
      sum, 
      userSum,
      baseAmount: baseUserTotalAmount,
      additionsAmount: additionsAmount,
      additionsData
    });
  } else if (baseUserTotalPost && baseUserTotalTax) {
    
    const basePost = parseNum(baseUserTotalPost); 
    const baseTax = parseNum(baseUserTotalTax); 
    const baseCalc = basePost - baseTax;
    calc = baseCalc + additionsTaxAmount;
    
    userMatch = Math.abs(Math.abs(calc) - Math.abs(userSum)) < 0.01;
    
    userComparisonText = generateComparisonText(true, userMatch, true, { 
      totalPost: baseUserTotalPost, 
      totalTax: baseUserTotalTax, 
      calc, 
      sum, 
      userSum,
      basePost: baseUserTotalPost,
      baseTax: baseUserTotalTax,
      additionsAmount: additionsTaxAmount,
      additionsData: additionsTaxData
    });
    
  } else {
    // 处理无用户金额数据的情况
    userMatch = false;
    userComparisonText = generateComparisonText(true, false, false, { 
      totalAmount: 'Null', 
      sum, 
      userSum,
      baseAmount: 'Null',
      additionsAmount: 0
    });
  }
  
  return {
    ai: { comparisonText: aiComparisonText, match: aiMatch, unavailable: false },
    user: { comparisonText: userComparisonText, match: userMatch },
    // Legacy fields for backward compatibility
    comparisonText: aiComparisonText, match: aiMatch, sumup: sum, totalAmount, totalTax, totalPost
  };
}

// Generate next manual index like User.Add_001 (find max existing) 
export function nextManualIndex(rows) {
  let max = 0;
  rows.forEach(r => {
    const idx = r.InvoiceItemIndex || (r.llm_response_by_user && r.llm_response_by_user.InvoiceItemIndex);
    if (idx && /^User\.Add_/i.test(idx)) {
      const m = idx.match(/(\d+)$/); if (m) { const n = parseInt(m[1]); if (n>max) max=n; }
    }
  });
  const next = (max+1).toString().padStart(3,'0');
  return `User.Add_${next}`;
}

export function sanitizeItemName(raw) {
  if (!raw) return '';
  const CONTAM=/^Add\s+Keyword(?:\s+to\s+[0-9A-Za-z_-]+)?$/i;
  const lines = String(raw).split(/\r?\n/).map(l=>l.trim()).filter(Boolean);
  while(lines.length && CONTAM.test(lines[lines.length-1])) lines.pop();
  return lines.join(' ');
}
