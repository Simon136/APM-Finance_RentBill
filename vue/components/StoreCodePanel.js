import { h, ref, onMounted, onBeforeUnmount } from 'https://unpkg.com/vue@3/dist/vue.esm-browser.prod.js';
import { patchStorecode } from '../services/api-invoices.js';

export default {
  name: 'StoreCodePanel',
  props: { invoice: { type: Object, required: true } },
  setup(props, { emit }) {
    const processing = ref(false);
    const isEditable = () => props.invoice.__userInputEnabled !== false; // default true
    const error = ref('');
    
    // 新增用户行相关状态
    const addingNewUser = ref(false);
    const newUserDraft = ref({});    function parseAI() {
      const raw = props.invoice.llm_storecode_response_v2;
      if (!raw) return null;
      try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
    }
    function parseUser() {
      const raw = props.invoice.llm_storecode_response_by_user;
      if (!raw) return null;
      try { return typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { return null; }
    }
    const aiObj = ref(parseAI());
    const userObj = ref(parseUser());
    // Timer removed per new requirement; keep previous Confirmed_time if present but no new timing.
    const editMode = ref(false);
    const form = ref({});
    
    // 获取用户行数据（支持主用户+新增用户）- 使用响应式数据
    const getUserRows = () => {
      const parsed = userObj.value; // 🎯 使用响应式 userObj.value 而不是 parseUser()
      if (!parsed) return [];
      
      const userRows = [];
      
      // 主用户数据（复杂对象结构）
      if (parsed.User_Name) {
        userRows.push({
          ...parsed,
          _isMainUser: true  // 标记为主用户
        });
      }
      
      // 新增用户数据（简化字符串结构）
      if (parsed.new_additions && Array.isArray(parsed.new_additions)) {
        parsed.new_additions.forEach((addition, index) => {
          userRows.push({
            ...addition,
            _isMainUser: false,  // 标记为新增用户
            _additionIndex: index
          });
        });
      }
      
      return userRows;
    };
    
    // 生成下一个User Number（用于内部跟踪，不在UI显示）
    const getNextUserNumber = () => {
      const parsed = userObj.value; // 🎯 使用响应式数据
      const existingAdditions = parsed?.new_additions || [];
      return `User_${existingAdditions.length + 2}`; // +2 因为主用户是 User_1
    };
    
    // 检测是否有新增行 - 使用响应式数据
    const hasNewAdditions = () => {
      const parsed = userObj.value; // 🎯 使用响应式 userObj.value
      return !!(parsed?.new_additions && parsed.new_additions.length > 0);
    };
    
    // 删除新增行
    function deleteNewAddition(additionIndex) {
      if (!editMode.value || processing.value) return;
      
      // 确认删除
      if (!confirm('Are you sure you want to delete this row?')) return;
      
      try {
        // 从本地数据中删除
        const parsed = parseUser() || {};
        const newAdditions = [...(parsed.new_additions || [])];
        newAdditions.splice(additionIndex, 1);
        
        // 🎯 强制触发响应式更新：创建完全新的对象
        userObj.value = JSON.parse(JSON.stringify({
          ...parsed,
          new_additions: newAdditions
        }));
        
        console.log(`[STORECODE_DELETE] Deleted addition at index ${additionIndex}, remaining: ${newAdditions.length}`);
        console.log('[STORECODE_DELETE] UI should update immediately');
      } catch (e) {
        console.error('[STORECODE_DELETE] Delete failed:', e);
        error.value = 'Delete failed';
      }
    }    // 检测是否存在 Shop Code (vendor_shopcode)
    const hasShopCode = () => {
      const ai = parseAI();
      return !!(ai && ai.vendor_shopcode && ai.vendor_shopcode.vendor_Shopcode);
    };
    
    // 获取 Shop Code 值
    const getShopCodeValue = () => {
      const ai = parseAI();
      return ai?.vendor_shopcode?.vendor_Shopcode || '';
    };
    let userObjBackup = null; // 备份userObj状态，用于Cancel时恢复

    // 刷新数据函数
    function refreshData() {
      aiObj.value = parseAI();
      userObj.value = parseUser();
      // 如果在编辑模式，重新初始化表单
      if (editMode.value) {
        initForm();
      }
      console.log('[STORECODE_REFRESH] Data refreshed - aiObj:', !!aiObj.value, 'userObj:', !!userObj.value);
    }

    // 监听刷新事件
    function __onInvoiceRefresh(evt) {
      if (evt && evt.detail && evt.detail.invoice_id === props.invoice.invoice_id) {
        try {
          refreshData();
          console.log('[STORECODE_REFRESH_TRIGGER] data refreshed via invoice-refresh-done event');
        } catch(e){ 
          console.warn('[STORECODE_REFRESH_TRIGGER] refresh failed', e); 
        }
      }
    }

    function initForm() {
      form.value = {};
      const src = userObj.value || {};
      const currentFields = getFields();
      currentFields.forEach(([label,key]) => {
        if (key === 'Shop Code') {
          // Shop Code 是只读的，不需要在表单中编辑
          return;
        }
        const obj = src[key] || src[label] || {};
        form.value[key] = obj.value_by_user || obj.value || '';
      });
    }

    function copyAIToUserIfEmpty() {
      const ai = parseAI();
      if (!ai) return;
      
      const currentFields = getFields();
      currentFields.forEach(([label, key]) => {
        if (key === 'Shop Code') {
          // Shop Code 是从 AI 数据中直接读取，不需要复制到 User 对象
          return;
        }
        
        const userField = userObj.value[key] || userObj.value[label];
        const userValue = userField?.value_by_user || '';
        
        // 只有User字段为空时才复制
        if (!userValue || userValue.trim() === '') {
          const aiField = ai[key] || ai[label];
          const aiValue = aiField?.value || aiField?.value_by_user || '';
          
          if (aiValue) {
            if (!userObj.value[key]) userObj.value[key] = {};
            userObj.value[key].value_by_user = aiValue;
          }
        }
      });
    }

    function enterEdit() {
      if (!isEditable()) return;
      if (!userObj.value) userObj.value = {}; // ensure object
      
      // 备份当前userObj状态
      userObjBackup = JSON.parse(JSON.stringify(userObj.value));
      
      // AI→User数据复制逻辑
      copyAIToUserIfEmpty();
      
      initForm();
      editMode.value = true;
    }
    function cancelEdit() {
      // 恢复到Overwrite之前的状态
      if (userObjBackup !== null) {
        userObj.value = userObjBackup;
        userObjBackup = null;
      }
      editMode.value = false;
    }
    
    // 开始添加新用户
    function beginAddNewUser() {
      if (!isEditable() || processing.value) return;
      
      // 🎯 预填充AI数据到新增草稿
      const ai = parseAI();
      const currentFields = getFields();
      
      newUserDraft.value = {};
      currentFields.forEach(([label, key]) => {
        if (key === 'Shop Code') {
          // Shop Code 不需要预填充，因为它是只读的
          return;
        }
        
        // 从AI数据中获取值作为默认值
        const aiField = ai?.[key] || ai?.[label] || {};
        const aiValue = aiField.value ?? aiField.value_by_user ?? '';
        newUserDraft.value[key] = aiValue;
      });
      
      console.log('[STORECODE_ADD] Pre-filled new user draft with AI data:', newUserDraft.value);
      addingNewUser.value = true;
    }
    
    // 取消添加新用户
    function cancelAddNewUser() {
      newUserDraft.value = {};
      addingNewUser.value = false;
    }
    
    // 提交新用户
    async function submitNewUser() {
      if (processing.value || !addingNewUser.value) return;
      processing.value = true;
      error.value = '';
      
      try {
        const payload = buildPayloadWithNewUser();
        const updated = await patchStorecode(props.invoice.invoice_id, payload);
        emit('updated', updated);
        
        // 更新本地数据
        userObj.value = typeof updated.llm_storecode_response_by_user === 'string' 
          ? JSON.parse(updated.llm_storecode_response_by_user) 
          : updated.llm_storecode_response_by_user;
        
        // 重置添加状态
        newUserDraft.value = {};
        addingNewUser.value = false;
        
        // 广播更新事件
        window.dispatchEvent(new CustomEvent('storecode-updated', { 
          detail: { 
            invoice_id: props.invoice.invoice_id, 
            updatedData: updated 
          } 
        }));
        
      } catch(e) {
        error.value = e.message || 'Failed to add new user';
      } finally {
        processing.value = false;
      }
    }
    async function submitEdit() {
      if (processing.value) return;
      if (!isEditable()) return;
      processing.value = true; error.value='';
      try {
        const payload = buildPayloadFromForm();
        const updated = await patchStorecode(props.invoice.invoice_id, payload);
        emit('updated', updated);
        userObj.value = typeof updated.llm_storecode_response_by_user === 'string' ? JSON.parse(updated.llm_storecode_response_by_user) : updated.llm_storecode_response_by_user;
        // 成功后清空备份
        userObjBackup = null;
        editMode.value = false;
        
        // 广播 storecode 更新完成事件，通知 Accounting 组件刷新
        try {
          window.dispatchEvent(new CustomEvent('storecode-updated', { 
            detail: { 
              invoice_id: props.invoice.invoice_id, 
              updatedData: updated 
            } 
          }));
          console.log('[STORECODE_UPDATE] Event dispatched for invoice_id:', props.invoice.invoice_id);
        } catch (eventError) {
          console.warn('[STORECODE_UPDATE] Failed to dispatch event:', eventError);
        }
      } catch(e){ error.value = e.message || 'Failed'; }
      finally { processing.value=false; }
    }

    // 动态构建 fields 数组，根据是否有 Shop Code 来决定列数
    const getFields = () => {
      const baseFields = [
        ['External Document No.','External Document No.'],
        ['Store Code','Store Code'],
        ['Source No.','Source No.']
      ];
      
      // 如果有 Shop Code，在 Source No. 后面插入
      if (hasShopCode()) {
        baseFields.push(['Shop Code','Shop Code']);
      }
      
      // 继续添加其余字段
      baseFields.push(
        ['InvoiceCurrencyCode','InvoiceCurrencyCode'],
        ['Invoice Total Amount','InvoiceTotalAmount'],
        ['Invoice Total Tax Amount','InvoiceTotalTaxAmount'],
        ['Invoice Total Amount(Post-tax)','InvoiceTotalAmount(Post-tax)']
      );
      
      return baseFields;
    };

    const toastVisible = ref(false);
    let toastTimer = null;
    async function acceptAI() {
      // 🚫 Accept功能已禁用
      console.log('🚫 [StoreCode Accept按钮] Accept功能已被禁用');
      return;
      
      if (processing.value) return;
      if (!isEditable()) return;
      processing.value = true; error.value='';
      try {
        const payload = buildPayloadCopyAI();
        const updated = await patchStorecode(props.invoice.invoice_id, payload);
        emit('updated', updated);
        userObj.value = typeof updated.llm_storecode_response_by_user === 'string' ? JSON.parse(updated.llm_storecode_response_by_user) : updated.llm_storecode_response_by_user;
        // success toast (1s)
        toastVisible.value = true;
        if (toastTimer) clearTimeout(toastTimer);
        toastTimer = setTimeout(()=> { toastVisible.value = false; }, 1000);
      } catch(e){ error.value = e.message || 'Failed'; }
      finally { processing.value=false; }
    }

    function buildPayloadCopyAI() {
      const ai = parseAI();
      const out = { User_Name: (window.ssoAuth && window.ssoAuth.getUserDisplayName && window.ssoAuth.getUserDisplayName()) || 'user', Confirmed_time: (userObj.value && userObj.value.Confirmed_time) || 0 };
      const currentFields = getFields();
      currentFields.forEach(([label, key]) => {
        if (key === 'Shop Code') {
          // Shop Code 特殊处理，不在这里处理
          return;
        }
        const aiField = ai?.[key] || ai?.[label] || {}; // tolerate both key forms
        out[key] = { value: aiField.value ?? aiField.value_by_user ?? '', value_by_user: aiField.value ?? aiField.value_by_user ?? '' };
      });
      
      // 🎯 新增：如果存在 Shop Code，保存为 vendor_Shopcode 字段
      if (hasShopCode()) {
        out.vendor_Shopcode = getShopCodeValue();
      }
      
      return out;
    }
    function buildPayloadFromForm() {
      const ai = parseAI();
      const existing = userObj.value || {}; // 🎯 获取现有数据，包含 new_additions
      
      const out = { 
        ...existing, // 🎯 保留所有现有数据，包括 new_additions 数组
        User_Name: (existing.User_Name) || (window.ssoAuth && window.ssoAuth.getUserDisplayName && window.ssoAuth.getUserDisplayName()) || 'user', 
        Confirmed_time: (existing.Confirmed_time) || 0 
      };
      
      const currentFields = getFields();
      currentFields.forEach(([label,key]) => {
        if (key === 'Shop Code') {
          // Shop Code 特殊处理，不在这里处理
          return;
        }
        const aiField = ai?.[key] || ai?.[label] || {};
        out[key] = {
          value: aiField.value ?? aiField.value_by_user ?? '',
          value_by_user: form.value[key] ?? ''
        };
      });
      
      // 🎯 新增：如果存在 Shop Code，保存为 vendor_Shopcode 字段
      if (hasShopCode()) {
        out.vendor_Shopcode = getShopCodeValue();
      }
      
      console.log('[STORECODE_SUBMIT] Payload includes new_additions:', !!(out.new_additions && out.new_additions.length > 0));
      return out;
    }
    
    // 构建包含新增用户的payload
    function buildPayloadWithNewUser() {
      const existing = userObj.value || {}; // 🎯 使用响应式数据
      const currentFields = getFields();
      
      // 构建新增用户数据（简化格式，直接存储字符串值）
      const newAddition = {};
      currentFields.forEach(([label, key]) => {
        if (key === 'Shop Code') {
          // Shop Code 不存储在 new_additions 中
          return;
        }
        newAddition[key] = newUserDraft.value[key] || '';
      });
      
      // 合并到现有数据结构
      const payload = {
        ...existing,  // 保持原有主用户数据不变
        new_additions: [
          ...(existing.new_additions || []),  // 保持现有的新增数据
          newAddition  // 添加新的用户数据
        ]
      };
      
      // 如果存在 Shop Code，确保 vendor_Shopcode 字段存在
      if (hasShopCode()) {
        payload.vendor_Shopcode = existing.vendor_Shopcode || getShopCodeValue();
      }
      
      return payload;
    }

    function cellValue(src, key, altLabel) {
      if (!src) return '';
      const obj = src[key] || src[altLabel];
      if (!obj) return '';
      return obj.value ?? obj.value_by_user ?? '';
    }
    function cellUserValue(src, key, altLabel) {
      if (!src) return '';
      const obj = src[key] || src[altLabel];
      if (!obj) return '';
      return obj.value_by_user ?? '';
    }
    
    // 处理用户行数据显示（区分主用户和新增用户）
    function getUserCellValue(userRow, key, label) {
      if (!userRow) return '';
      
      // 主用户：使用复杂对象结构
      if (userRow._isMainUser) {
        return cellUserValue(userRow, key, label);
      }
      
      // 新增用户：直接使用字符串值
      return userRow[key] || '';
    }

    // 专门处理 Shop Code 的显示
    function getShopCodeCellValue(isAI = true) {
      if (isAI) {
        return getShopCodeValue(); // 从 AI 数据中获取
      } else {
        // User 行优先显示已保存的 vendor_Shopcode 值，否则显示 AI 值
        const userSavedValue = userObj.value?.vendor_Shopcode;
        return userSavedValue || getShopCodeValue();
      }
    }
    
    // 渲染新用户添加行
    function renderNewUserRow() {
      if (!addingNewUser.value) return null;
      const currentFields = getFields();
      
      return h('tr', { class: 'new-user-row' }, [
        h('td', { 
          style: 'font-weight:bold;text-align:center;background:#fff3cd;color:#856404;' 
        }, 'User'),
        ...currentFields.map(([label, key]) => {
          if (key === 'Shop Code') {
            return h('td', { 
              style: 'background:#f8f9fa;color:#6c757d;text-align:center;' 
            }, '—');
          }
          
          return h('td', { style: 'padding:4px;' }, [
            h('input', {
              type: 'text',
              value: newUserDraft.value[key] || '',
              onInput: e => newUserDraft.value[key] = e.target.value,
              placeholder: label,
              style: 'width:100%;padding:8px 12px;border:1px solid #dcdfe6;border-radius:4px;font-size:14px;box-sizing:border-box;'
            })
          ]);
        }),
        // 新增行的操作列（空白）
        ...(hasNewAdditions() ? [h('td', { style: 'background:#fff3cd;' })] : [])
      ]);
    }
    
    // 渲染新用户操作按钮行
    function renderNewUserActions() {
      if (!addingNewUser.value) return null;
      const currentFields = getFields();
      const Btn = (window.ElementPlus && window.ElementPlus.ElButton) || 'button';
      
      return h('tr', { class: 'new-user-actions' }, [
        h('td', { 
          colspan: currentFields.length + 1 + (editMode.value && hasNewAdditions() ? 1 : 0), 
          style: 'text-align:center;padding:8px;background:#f8f9fa;' 
        }, [
          h('div', { style: 'display:flex;gap:8px;justify-content:center;' }, [
            h(Btn, {
              disabled: processing.value,
              onClick: submitNewUser,
              style: 'background:#d4edda;border:1px solid #c3e6cb;color:#155724;padding:4px 12px;border-radius:4px;cursor:pointer;'
            }, processing.value ? 'Adding...' : 'Add'),
            h(Btn, {
              disabled: processing.value,
              onClick: cancelAddNewUser,
              style: 'background:#f8d7da;border:1px solid #f5c6cb;color:#721c24;padding:4px 12px;border-radius:4px;cursor:pointer;'
            }, 'Cancel')
          ])
        ])
      ]);
    }
    
    // 渲染添加新用户按钮行
    function renderAddUserButton() {
      // 🎯 修正：只有在编辑模式且未添加新用户时才显示新增按钮
      if (addingNewUser.value || !editMode.value) return null;
      const currentFields = getFields();
      
      return h('tr', { class: 'add-user-container' }, [
        h('td', { 
          colspan: currentFields.length + 1 + (hasNewAdditions() ? 1 : 0), 
          style: 'text-align:center;padding:10px;border:1px dashed #ccc;background:#f9f9f9;' 
        }, [
          h('button', {
            onClick: beginAddNewUser,
            disabled: processing.value || !isEditable(),
            title: 'Add New User',
            style: `background:#ffffff;color:#333333;border:1px solid #ddd;border-radius:50%;width:30px;height:30px;cursor:${(processing.value||!isEditable())?'not-allowed':'pointer'};font-size:16px;font-weight:600;box-shadow:0 2px 4px rgba(0,0,0,0.18);transition:all .2s;display:inline-flex;align-items:center;justify-content:center;${(processing.value||!isEditable())?'opacity:.55;':''}`
          }, '+')
        ])
      ]);
    }

    // 生命周期钩子：设置和清理刷新事件监听
    onMounted(() => {
      try { 
        window.addEventListener('invoice-refresh-done', __onInvoiceRefresh); 
        console.log('[STORECODE_REFRESH] Event listener added for invoice_id:', props.invoice.invoice_id);
      } catch {}
    });

    onBeforeUnmount(() => {
      try { 
        window.removeEventListener('invoice-refresh-done', __onInvoiceRefresh); 
        console.log('[STORECODE_REFRESH] Event listener removed');
      } catch {}
    });

    return () => {
      const currentFields = getFields(); // 动态获取当前字段列表
      
      return h('div', { class: 'storecode-panel-vue' }, [
        h('table', { class: 'storecode-table' }, [
          h('thead', {}, [
            // Action row placed ABOVE the title/header row per new requirement
            h('tr', { class: 'storecode-actions-row' }, [
              h('th', { colspan: currentFields.length + 1 + (editMode.value && hasNewAdditions() ? 1 : 0), style: 'padding:4px 6px;position:relative;background:#fafafa;' }, [
              (() => {
                const Btn = (window.ElementPlus && window.ElementPlus.ElButton) || 'button';
                if (!editMode.value) {
                  return h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;' }, [
                    // StoreCode Accept按钮已禁用隐藏
                    // h(Btn, { class:'soft-action-btn', disabled: processing.value || !isEditable(), onClick: acceptAI, plain:true, style:`background:#FFC5C5;border:none;color:#222;${(!isEditable()||processing.value)?'opacity:.55;cursor:not-allowed;':''}` }, processing.value? '...' : 'Accept'),
                    h(Btn, { class:'soft-action-btn', disabled: processing.value || !isEditable(), onClick: enterEdit, plain:true, style:`background:#BBDEFB;border:none;color:#222;${(!isEditable()||processing.value)?'opacity:.55;cursor:not-allowed;':''}` }, 'Review')
                  ]);
                }
                // edit mode buttons
                return h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;align-items:center;' }, [
                  h(Btn, { class:'soft-action-btn', disabled: processing.value || !isEditable(), onClick: submitEdit, plain:true, style:`background:#D4F8D4;border:none;color:#222;${(!isEditable()||processing.value)?'opacity:.55;cursor:not-allowed;':''}` }, processing.value? 'Saving...' : 'Submit'),
                  h(Btn, { class:'soft-action-btn', disabled: processing.value, onClick: cancelEdit, plain:true, style:'background:#EAEAEA;border:none;color:#222;' }, 'Cancel')
                ]);
              })(),
              // Accept功能已禁用，相关提示消息也已隐藏
              // toastVisible.value && h('div', { style:'position:absolute;top:0;right:12px;transform:translateY(-100%);background:rgba(0,0,0,0.85);color:#fff;padding:4px 8px;border-radius:4px;font-size:11px;pointer-events:none;' }, 'Accept.AI submitted successfully')
            ])
          ]),
            // Title/header row
            h('tr', {}, [ 
              h('th', { style:'width:80px;' }, ''), 
              ...currentFields.map(([label]) => h('th', {}, label)),
              // 编辑模式且有新增行时，添加操作列表头
              ...(editMode.value && hasNewAdditions() ? [h('th', { style:'width:80px;text-align:center;' }, 'Actions')] : [])
            ]),
            // AI data row
            h('tr', {}, [
              h('td', { style:'font-weight:bold;text-align:center;background:#e8fbe8;' }, 'AI'),
              ...currentFields.map(([label, key]) => {
                if (key === 'Shop Code') {
                  return h('td', { style:'background:#e8fbe8;' }, getShopCodeCellValue(true));
                }
                return h('td', { style:'background:#e8fbe8;' }, cellValue(aiObj.value, key, label));
              }),
              // 编辑模式且有新增行时，AI行添加空的操作列
              ...(editMode.value && hasNewAdditions() ? [h('td', { style:'background:#e8fbe8;' })] : [])
            ]),
            // User data rows (支持多用户)
            ...(() => {
              const userRows = getUserRows();
              
              if (userRows.length === 0) {
                // 没有用户数据时显示默认行
                return [h('tr', {}, [
                  h('td', { style:'text-align:center;vertical-align:top;font-weight:bold;background:#f0f0f0;' }, 'User'),
                  ...currentFields.map(([label,key]) => {
                    if (key === 'Shop Code') {
                      const shopCodeValue = getShopCodeValue();
                      return h('td', { style: 'background:#f0f0f0;color:#555;' }, shopCodeValue);
                    }
                    
                    // 🎯 修复：在编辑模式下显示输入框
                    if (editMode.value) {
                      return h('td', { style:'vertical-align:top;' }, [ 
                        h('textarea', { 
                          rows:1, 
                          value: form.value[key] || '', 
                          onInput: e=> form.value[key]=e.target.value, 
                          style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', 
                          onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, 
                          onBlur:e=>{e.target.style.borderColor="#dcdfe6";} 
                        }) 
                      ]);
                    }
                    
                    return h('td', { style: 'background:#f0f0f0;color:#555;' }, '');
                  }),
                  // 编辑模式且有新增行时，默认用户行添加空的操作列
                  ...(editMode.value && hasNewAdditions() ? [h('td', { style:'background:#f0f0f0;' })] : [])
                ])];
              }
              
              // 渲染所有用户行
              return userRows.map((userRow, index) => {
                return h('tr', { key: `user-${index}` }, [
                  h('td', { 
                    style: 'text-align:center;vertical-align:top;font-weight:bold;background:#f0f0f0;' 
                  }, 'User'),
                  ...currentFields.map(([label, key]) => {
                    if (key === 'Shop Code') {
                      const shopCodeValue = getShopCodeValue();
                      const isConfirmed = !!(userObj.value?.vendor_Shopcode);
                      const style = isConfirmed ? 'background:#bbdefb;color:#0d47a1;font-weight:600;' : 'background:#f0f0f0;color:#555;';
                      return h('td', { style }, shopCodeValue);
                    }
                    
                    if (editMode.value) {
                      // 🎯 编辑模式下所有用户行都可以编辑（主用户和新增用户）
                      let currentValue, updateHandler;
                      
                      if (userRow._isMainUser) {
                        // 主用户：使用 form.value[key] 和现有逻辑
                        currentValue = form.value[key];
                        updateHandler = e => form.value[key] = e.target.value;
                      } else {
                        // 新增用户：直接修改 userObj.value.new_additions[index][key]
                        currentValue = userRow[key] || '';
                        updateHandler = e => {
                          // 🎯 强制触发响应式更新：创建完全新的对象
                          const newUserObj = JSON.parse(JSON.stringify(userObj.value));
                          if (!newUserObj.new_additions) newUserObj.new_additions = [];
                          if (!newUserObj.new_additions[userRow._additionIndex]) {
                            newUserObj.new_additions[userRow._additionIndex] = {};
                          }
                          newUserObj.new_additions[userRow._additionIndex][key] = e.target.value;
                          userObj.value = newUserObj;
                          console.log(`[STORECODE_EDIT] Updated new_additions[${userRow._additionIndex}][${key}] = ${e.target.value}`);
                        };
                      }
                      
                      return h('td', { style:'vertical-align:top;' }, [ 
                        h('textarea', { 
                          rows:1, 
                          value: currentValue || '', 
                          onInput: updateHandler, 
                          style:'width:100%;box-sizing:border-box;font-size:14px;padding:8px 12px;line-height:1.4;resize:vertical;min-height:40px;border:1px solid #dcdfe6;border-radius:4px;color:#606266;background-color:#fff;transition:border-color 0.2s cubic-bezier(0.645,0.045,0.355,1);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif;', 
                          onFocus:e=>{e.target.style.borderColor="#409eff";e.target.style.outline="0";}, 
                          onBlur:e=>{e.target.style.borderColor="#dcdfe6";} 
                        }) 
                      ]);
                    }
                    
                    const raw = getUserCellValue(userRow, key, label);
                    const has = !!(raw && String(raw).trim() !== '');
                    const style = has ? 'background:#bbdefb;color:#0d47a1;font-weight:600;' : 'background:#f0f0f0;color:#555;';
                    return h('td', { style }, raw);
                  }),
                  // 操作列：只在编辑模式且有新增行时显示
                  ...(editMode.value && hasNewAdditions() ? [
                    h('td', { 
                      style: 'text-align:center;vertical-align:middle;background:#f0f0f0;' 
                    }, [
                      // 只有新增用户行显示删除按钮
                      !userRow._isMainUser ? h('button', {
                        onClick: () => deleteNewAddition(userRow._additionIndex),
                        disabled: processing.value,
                        style: 'background:#FFCDD2;color:#d32f2f;border:1px solid:#f8bbd9;padding:4px 8px;border-radius:4px;cursor:pointer;font-size:12px;font-weight:500;transition:all 0.2s;',
                        title: 'Delete this row'
                      }, 'Delete') : null
                    ])
                  ] : [])
                ]);
              });
            })(),
            // 新用户添加行
            renderNewUserRow(),
            // 新用户操作按钮行
            renderNewUserActions(),
            // 添加用户按钮行
            renderAddUserButton()
          ])
        ]),
        error.value && h('div', { style:'color:#e74c3c;font-size:12px;margin-top:4px;' }, error.value)
      ]);
    };
  }
};
