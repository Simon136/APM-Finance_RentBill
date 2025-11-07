import {
  S3,
  PutObjectCommand,
  GetObjectCommand,
} from '@aws-sdk/client-s3';
import {
  DynamoDB,
  QueryCommand,
  UpdateItemCommand,
  PutItemCommand,
  GetItemCommand,
  DeleteItemCommand,
  ScanCommand,
} from '@aws-sdk/client-dynamodb';
import { DynamoDBDocument } from '@aws-sdk/lib-dynamodb';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

// Azure AD JWT 验证相关导入 - 恢复完整验证
import jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';

const REGION = 'ap-southeast-1';
const BUCKET = 'ai-finance-bucket-sg';
const INVOICE_TABLE = 'invoices-v3';
const INVOICE_TEMPLATES_TABLE = 'invoice_templates';

// Azure AD JWT 验证配置
const AZURE_TENANT_ID = process.env.AZURE_TENANT_ID || '003eb209-7464-4ea7-a971-ae1d22b94ab4';
const AZURE_CLIENT_ID = process.env.AZURE_CLIENT_ID || '8c56364f-3e6a-46a9-8c9f-6b1b9c0418ff';
const JWT_ENABLED = process.env.JWT_ENABLED !== 'false'; // 默认启用，可通过环境变量禁用

const s3 = new S3({ region: REGION });
const dynamodb = DynamoDBDocument.from(new DynamoDB({ region: REGION }));

// Azure AD v2.0 JWKS 客户端配置
const v2Client = jwksClient({
  jwksUri: `https://login.microsoftonline.com/${AZURE_TENANT_ID}/discovery/v2.0/keys`,
  cache: true,
  cacheMaxAge: 86400000, // 24小时缓存
  rateLimit: true,
  jwksRequestsPerMinute: 10,
});

// Azure AD v1.0 JWKS 客户端配置（备用，以防有缓存的v1.0 token）
const v1Client = jwksClient({
  jwksUri: `https://login.microsoftonline.com/${AZURE_TENANT_ID}/discovery/keys`,
  cache: true,
  cacheMaxAge: 86400000,
  rateLimit: true,
  jwksRequestsPerMinute: 10,
});

// Helper: API Gateway response with CORS headers
function response(statusCode, body, headers = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*', // Allow all origins
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      ...headers,
    },
    body: body ? JSON.stringify(body) : '',
  };
}

// Helper: parse JSON body
function parseBody(event) {
  if (event.body) {
    try {
      return JSON.parse(event.body);
    } catch (e) {
      return {};
    }
  }
  return {};
}

// ========== Azure AD JWT 验证 ==========

// 验证 JWT Token - Azure AD v2.0版本
async function verifyJwtToken(token) {
  return new Promise((resolve, reject) => {
    // 首先解码token头部和载荷（不验证签名）
    let header, payload, tokenVersion;
    try {
      header = JSON.parse(atob(token.split('.')[0]));
      payload = JSON.parse(atob(token.split('.')[1]));
      
      console.log('🔐 Token Header:', header);
      console.log('🔐 Token Payload:', {
        iss: payload.iss,
        aud: payload.aud,
        sub: payload.sub,
        exp: new Date(payload.exp * 1000),
        iat: new Date(payload.iat * 1000),
        scp: payload.scp,
        roles: payload.roles
      });
      
      // 强制只接受v2.0 token（accessTokenAcceptedVersion: 2）
      const expectedIssuerV2 = `https://login.microsoftonline.com/${AZURE_TENANT_ID}/v2.0`;
      
      if (payload.iss !== expectedIssuerV2) {
        console.error('🔐 Invalid issuer. Expected v2.0:', expectedIssuerV2, 'Got:', payload.iss);
        if (payload.iss.includes('sts.windows.net')) {
          console.error('🔐 Detected v1.0 token. Please clear browser cache and re-login to get v2.0 token.');
        }
        return reject(new Error('Invalid issuer - only Azure AD v2.0 tokens are accepted'));
      }
      
      tokenVersion = 'v2.0';
      console.log(`🔐 Azure AD ${tokenVersion} issuer validation passed:`, payload.iss);
      
    } catch (decodeError) {
      console.error('🔐 Failed to decode token:', decodeError);
      return reject(new Error('Invalid token format'));
    }

    // 只使用v2.0 JWKS客户端
    const jwksClient = v2Client;
    const clientName = 'v2.0';
    
    // JWKS验证
    const getKey = (header, callback) => {
      console.log(`🔐 Getting signing key for kid: ${header.kid} (using ${clientName} client)`);
      jwksClient.getSigningKey(header.kid, (err, key) => {
        if (err) {
          console.error(`🔐 Failed to get signing key from ${clientName} client:`, err);
          return callback(err);
        }
        const signingKey = key.publicKey || key.rsaPublicKey;
        console.log(`🔐 Signing key obtained successfully from ${clientName} client`);
        callback(null, signingKey);
      });
    };

    // 获取token中的实际audience
    const tokenAudience = payload.aud;
    console.log('🔐 Token actual audience:', tokenAudience);
    
    // 首先尝试使用token中的实际audience
    const actualAudienceOptions = {
      audience: tokenAudience,
      algorithms: ['RS256']
    };
    
    console.log('🔐 Verification options (Token Audience):', actualAudienceOptions);

    jwt.verify(token, getKey, actualAudienceOptions, (err, decoded) => {
      if (err) {
        console.error('🔐 JWT verification failed with token audience:', err.message);
        console.error('🔐 Detailed error:', {
          name: err.name,
          message: err.message,
          tokenIssuer: payload.iss,
          tokenAudience: payload.aud,
          kid: header.kid
        });
        
        // 尝试使用客户端ID作为audience
        const clientIdOptions = {
          audience: AZURE_CLIENT_ID,
          algorithms: ['RS256']
        };
        
        console.log('🔐 Trying Client ID audience:', clientIdOptions);
        
        jwt.verify(token, getKey, clientIdOptions, (clientErr, clientDecoded) => {
          if (clientErr) {
            console.error('🔐 JWT verification failed with Client ID audience:', clientErr.message);
            console.error('🔐 All v2.0 verification attempts failed');
            return reject(new Error('JWT token verification failed: ' + clientErr.message));
          }
          console.log(`🔐 JWT verified successfully with Client ID audience (${clientName}) for user:`, clientDecoded.preferred_username || clientDecoded.upn || clientDecoded.email);
          resolve(clientDecoded);
        });
      } else {
        console.log(`🔐 JWT verified successfully with token audience (${clientName}) for user:`, decoded.preferred_username || decoded.upn || decoded.email);
        resolve(decoded);
      }
    });
  });
}

// JWT 验证中间件 - 完整v2.0验证版本
async function authenticateRequest(event) {
  // 临时禁用JWT验证用于调试（通过环境变量控制）
  if (process.env.DISABLE_JWT_FOR_DEBUG === 'true') {
    console.log('🔐 JWT verification disabled for debugging');
    return {
      authenticated: true,
      user: { id: 'debug-user', email: 'debug@example.com', bypass: true }
    };
  }

  // 如果 JWT 验证被禁用，直接返回成功
  if (!JWT_ENABLED) {
    console.log('🔐 JWT verification is disabled');
    return { authenticated: true, user: { bypass: true } };
  }

  const authHeader = event.headers?.Authorization || event.headers?.authorization;
  
  if (!authHeader) {
    console.log('🔐 Missing authorization header');
    throw new Error('Missing authorization header. Please provide Authorization: Bearer <token>');
  }

  if (!authHeader.startsWith('Bearer ')) {
    console.log('🔐 Invalid authorization header format:', authHeader.substring(0, 20) + '...');
    throw new Error('Invalid authorization header format. Expected: Bearer <token>');
  }

  const token = authHeader.substring(7); // 移除 "Bearer " 前缀
  
  if (!token) {
    console.log('🔐 Missing JWT token in authorization header');
    throw new Error('Missing JWT token in authorization header');
  }

  console.log('🔐 Processing JWT token (v2.0 full verification), length:', token.length);

  try {
    const userInfo = await verifyJwtToken(token);
    console.log('🔐 v2.0 Authentication successful for:', userInfo.preferred_username || userInfo.upn || userInfo.email);
    return {
      authenticated: true,
      user: {
        id: userInfo.sub || userInfo.oid,
        email: userInfo.preferred_username || userInfo.upn || userInfo.email,
        name: userInfo.name,
        tenant: userInfo.tid,
        roles: userInfo.roles || [],
        groups: userInfo.groups || [],
        raw: userInfo
      }
    };
  } catch (error) {
    console.error('🔐 v2.0 Authentication failed:', error.message);
    throw new Error(`JWT token verification failed: ${error.message}`);
  }
}

async function listInvoices(query) {
  const { region_country, year_month, status, lastKey, pageSize } = query;

  const includeFields = [
    "processed_at",
    "status",
    "uploaded_at",
    "original_filename",
    "region_country",
    "file_key_s3",
    "llm_itemlist_response",
    "sequence",
    "invoice_id",
    "md5", // 新增字段
    // "llm_itemlist_accounting_mapping_response",
    "llm_itemlist_accounting_mapping_response_by_user",
    "voucher_filename",
    "year_month",
    "llm_storecode_response_v2",
    "llm_itemlist_accounting_mapping_response_v2",
    "llm_storecode_response_by_user",
    "llm_customtext_by_user" // 新增字段，供前端列表读取
  ];

  const projectionConfig = {
    ProjectionExpression: includeFields.map(f => `#${f}`).join(', '),
    ExpressionAttributeNames: Object.fromEntries(includeFields.map(f => [`#${f}`, f]))
  };

  // pageSize 控制分页大小
  const pageSizeNum = pageSize ? Number(pageSize) : 0;

  let params = {
    TableName: INVOICE_TABLE,
    Limit: pageSizeNum > 0 ? pageSizeNum : 100, // 如果分页模式，Limit=pageSize，否则默认100
    ...projectionConfig
  };

  let allItems = [];
  let lastEvaluatedKey = lastKey ? JSON.parse(decodeURIComponent(lastKey)) : undefined;

  if (region_country && year_month) {
    params.IndexName = 'RegionYearMonthIndex';
    params.KeyConditionExpression = 'region_country = :region AND year_month = :year_month';
    params.ExpressionAttributeValues = {
      ':region': region_country,
      ':year_month': year_month,
    };
    if (status) {
      params.FilterExpression = 'status = :status';
      params.ExpressionAttributeValues[':status'] = status;
    }
  } else {
    if (status) {
      params.FilterExpression = 'status = :status';
      params.ExpressionAttributeValues = { ':status': status };
    }
  }

  // 如果 pageSize > 0，分页模式：只查一页
  if (pageSizeNum > 0) {
    if (lastEvaluatedKey) {
      params.ExclusiveStartKey = lastEvaluatedKey;
    }
    let result;
    if (region_country && year_month) {
      result = await dynamodb.query(params);
    } else {
      result = await dynamodb.scan(params);
    }
    return {
      items: result.Items,
      lastKey: result.LastEvaluatedKey
        ? encodeURIComponent(JSON.stringify(result.LastEvaluatedKey))
        : null
    };
  }

  // 原有模式：查完所有页
  do {
    if (lastEvaluatedKey) {
      params.ExclusiveStartKey = lastEvaluatedKey;
    }

    let result;
    if (region_country && year_month) {
      result = await dynamodb.query(params);
    } else {
      result = await dynamodb.scan(params);
    }

    allItems.push(...result.Items);

    lastEvaluatedKey = result.LastEvaluatedKey;
  } while (lastEvaluatedKey);

  return { items: allItems, lastKey: null };
}


// 2. Get single invoice by ID
async function getInvoice(invoice_id) {
  const result = await dynamodb.get({
    TableName: INVOICE_TABLE,
    Key: { invoice_id },
  });
  if (!result.Item) throw new Error('Invoice not found');

  // Parse llm_storecode_response_by_user if it's stored as string
  const item = { ...result.Item };
  if (typeof item.llm_storecode_response_by_user === 'string') {
    try {
      item.llm_storecode_response_by_user = JSON.parse(item.llm_storecode_response_by_user);
    } catch (e) {
      console.warn('Failed to parse llm_storecode_response_by_user as JSON', e);
    }
  }

  // Parse llm_itemlist_accounting_mapping_response_by_user if it's stored as string
  if (typeof item.llm_itemlist_accounting_mapping_response_by_user === 'string') {
    try {
      item.llm_itemlist_accounting_mapping_response_by_user = JSON.parse(item.llm_itemlist_accounting_mapping_response_by_user);
    } catch (e) {
      console.warn('Failed to parse llm_itemlist_accounting_mapping_response_by_user as JSON', e);
    }
  }

  const { raw_ocr_text, OCR_location_text, ...safeItem } = item;
  return safeItem;
}

// 3. Update invoice (partial update) — Modified to store as JSON string
async function updateInvoice(invoice_id, updateFields) {
  const allowed = ['status', 'md5', 'llm_storecode_response_by_user', 'llm_itemlist_accounting_mapping_response_by_user', 'llm_customtext_by_user'];
  const updateExpr = [];
  const exprAttrNames = {};
  const exprAttrValues = {};

  for (const k of allowed) {
    if (updateFields[k] !== undefined) {
      updateExpr.push(`#${k} = :${k}`);
      exprAttrNames[`#${k}`] = k;

      // Serialize complex fields as JSON string
      if (
        k === 'llm_storecode_response_by_user' ||
        k === 'llm_itemlist_accounting_mapping_response_by_user' ||
        k === 'llm_customtext_by_user'
      ) {
        exprAttrValues[`:${k}`] = JSON.stringify(updateFields[k]);
      } else {
        exprAttrValues[`:${k}`] = updateFields[k];
      }
    }
  }

  if (updateExpr.length === 0) {
    throw new Error('No valid fields to update');
  }

  const result = await dynamodb.update({
    TableName: INVOICE_TABLE,
    Key: { invoice_id },
    UpdateExpression: 'SET ' + updateExpr.join(', '),
    ExpressionAttributeNames: exprAttrNames,
    ExpressionAttributeValues: exprAttrValues,
    ReturnValues: 'ALL_NEW',
  });

  // Parse back the response to return JSON object (not string)
  const updatedItem = { ...result.Attributes };
  if (typeof updatedItem.llm_storecode_response_by_user === 'string') {
    try {
      updatedItem.llm_storecode_response_by_user = JSON.parse(updatedItem.llm_storecode_response_by_user);
    } catch (e) {}
  }
  if (typeof updatedItem.llm_itemlist_accounting_mapping_response_by_user === 'string') {
    try {
      updatedItem.llm_itemlist_accounting_mapping_response_by_user = JSON.parse(updatedItem.llm_itemlist_accounting_mapping_response_by_user);
    } catch (e) {}
  }
  if (typeof updatedItem.llm_customtext_by_user === 'string') {
    try {
      updatedItem.llm_customtext_by_user = JSON.parse(updatedItem.llm_customtext_by_user);
    } catch (e) {}
  }
  return updatedItem;
}

// 4. Create invoice (blocked)
async function createInvoice(data) {
  const required = [
    'invoice_id', 'md5', 'region_country', 'year_month', 'status',
    'file_key_s3', 'original_filename', 'voucher_filename', 'sequence', 'uploaded_at'
  ];
  for (const k of required) {
    if (!data[k]) throw new Error(`Missing required field: ${k}`);
  }
  throw new Error("Invoice creation is not allowed through this API");
}

// 5. Delete invoice (blocked)
async function deleteInvoice(invoice_id) {
  throw new Error("Invoice deletion is not allowed through this API");
}

// 6. Get invoice template by region and template_type
async function getInvoiceTemplate(region, template_type) {
  const result = await dynamodb.get({
    TableName: INVOICE_TEMPLATES_TABLE,
    Key: { region, template_type }
  });
  
  if (!result.Item) throw new Error('Invoice template not found');
  return result.Item;
}

// 7. Update invoice template by region and template_type
async function updateInvoiceTemplate(region, template_type, templates_text) {
  const result = await dynamodb.update({
    TableName: INVOICE_TEMPLATES_TABLE,
    Key: { region, template_type },
    UpdateExpression: 'SET templates_text = :templates_text',
    ExpressionAttributeValues: {
      ':templates_text': templates_text
    },
    ReturnValues: 'ALL_NEW'
  });
  
  return result.Attributes;
}

// 6. Generate S3 upload presigned URL
async function getUploadUrl({ region_country, year_month, filename, contentType }) {
  if (!region_country || !year_month || !filename) {
    throw new Error('Missing required parameters: region_country, year_month, filename');
  }
  const key = `ai-finance-rental/${region_country}/${year_month}/${filename}`;
  const command = new PutObjectCommand({
    Bucket: BUCKET,
    Key: key,
    ContentType: contentType || 'application/pdf',
  });
  const url = await getSignedUrl(s3, command, { expiresIn: 600 }); // 10 mins
  return { url, key };
}

// 7. Generate S3 download presigned URL
async function getDownloadUrl({ key }) {
  if (!key) throw new Error('Missing key');
  const command = new GetObjectCommand({
    Bucket: BUCKET,
    Key: key,
  });
  const url = await getSignedUrl(s3, command, { expiresIn: 600 });
  return { url };
}

// 8. Generate PDF presigned URL for invoice viewing
async function getPDFUrl(invoice_id) {
  // First get the invoice to retrieve the file_key_s3
  const result = await dynamodb.get({
    TableName: INVOICE_TABLE,
    Key: { invoice_id },
  });
  
  if (!result.Item) throw new Error('Invoice not found');
  
  const fileKey = result.Item.file_key_s3;
  if (!fileKey) throw new Error('No PDF file key found for this invoice');
  
  const command = new GetObjectCommand({
    Bucket: BUCKET,
    Key: fileKey,
  });
  
  const url = await getSignedUrl(s3, command, { expiresIn: 3600 }); // 1 hour expiry for PDF viewing
  return { 
    url, 
    key: fileKey,
    invoice_id,
    expires_in: 3600
  };
}

// 9. Generate PDF presigned URL by S3 path components (for proxy+ route)
async function getPDFUrlByPath(region, yearMonth, pdfName) {
  // Construct the S3 key based on the path pattern
  //const key = `ai-finance-rental/${region}/${yearMonth}/${pdfName}.pdf`;
  
  //console.log(`Attempting to generate PDF URL for key: ${key}`);
  // Pure no-validation mode: allow nested paths and any characters, only ensure non-empty and append .pdf if last segment lacks it
  const rawName = (pdfName || '').trim();
  if (!rawName) throw new Error('Empty pdf name');
  const segments = rawName.split('/');
  const lastIdx = segments.length - 1;
  const lastHasExt = /\.pdf$/i.test(segments[lastIdx]);
  if (!lastHasExt) {
    segments[lastIdx] = segments[lastIdx] + '.pdf';
  }
  const finalFileName = segments.join('/');
  const key = `ai-finance-rental/${region}/${yearMonth}/${finalFileName}`;
  console.log(`Attempting to generate PDF URL for key: ${key} (mode=${lastHasExt ? 'full' : 'bare'})`);
  try {
    // Create the command to get the object
    const command = new GetObjectCommand({
      Bucket: BUCKET,
      Key: key,
    });
    
    // Generate presigned URL
    const url = await getSignedUrl(s3, command, { expiresIn: 3600 }); // 1 hour expiry
    
    console.log(`Successfully generated PDF URL for: ${key}`);
    
    return { 
      url, 
      key,
      region,
      year_month: yearMonth,
      pdf_name: pdfName,
      bucket: BUCKET,
      expires_in: 3600,
  pdf_name_mode: lastHasExt ? 'full' : 'bare',
      generated_at: new Date().toISOString()
    };
  } catch (error) {
    console.error(`Error generating PDF URL for ${key}:`, error);
    
    if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) {
      throw new Error(`PDF file not found: ${key}`);
    }
    throw new Error(`Failed to generate PDF URL: ${error.message}`);
  }
}

// ========== ROUTER ==========

export const handler = async (event) => {
  try {
    const method = event.httpMethod || event.requestContext?.http?.method;
    let path = event.path || event.rawPath;
    const query = event.queryStringParameters || {};
    const body = parseBody(event);

    // Remove stage prefix from path if present (e.g., /dev/invoices -> /invoices)
    if (path && path.startsWith('/dev/')) {
      path = path.substring(4); // Remove '/dev' prefix
    }

    console.log(`${method} ${path}`, { originalPath: event.path || event.rawPath, query, pathParameters: event.pathParameters });

    // Handle CORS preflight (OPTIONS) - 无需验证
    if (method === 'OPTIONS') {
      return response(200, null, {
        'Content-Length': '0',
      });
    }

    // ========== JWT 验证 ==========
    let authResult;
    try {
      authResult = await authenticateRequest(event);
      console.log('Authentication successful:', authResult.user.email || 'Unknown user');
      
      // 将用户信息添加到事件对象中，供后续业务逻辑使用
      event.userInfo = authResult.user;
    } catch (authError) {
      console.error('Authentication failed:', authError.message);
      return response(401, {
        error: 'Authentication required',
        message: authError.message,
        details: 'Please provide a valid Azure AD Bearer token in the Authorization header'
      });
    }

    // ========== 业务逻辑路由（验证通过后执行） ==========

    // GET /invoices - list invoices
    if (method === 'GET' && path === '/invoices') {
      const result = await listInvoices(query);
      return response(200, { 
        ...result, 
        user: authResult.user.email,
        authenticated_at: new Date().toISOString()
      });
    }

    // GET /invoices/{id}
    const invoiceIdMatch = path.match(/^\/invoices\/(.+)$/);
    if (method === 'GET' && invoiceIdMatch) {
      const invoice_id = decodeURIComponent(invoiceIdMatch[1]);
      const item = await getInvoice(invoice_id);
      return response(200, { 
        ...item, 
        accessed_by: authResult.user.email,
        accessed_at: new Date().toISOString()
      });
    }

    // PATCH /invoices/{id}
    if (method === 'PATCH' && invoiceIdMatch) {
      const invoice_id = decodeURIComponent(invoiceIdMatch[1]);
      const updated = await updateInvoice(invoice_id, body);
      return response(200, { 
        ...updated,
        updated_by: authResult.user.email,
        updated_at: new Date().toISOString()
      });
    }

    // POST /invoices - create (blocked)
    if (method === 'POST' && path === '/invoices') {
      await createInvoice(body);
      return response(201, {}); // Will throw before this
    }

    // DELETE /invoices/{id} - delete (blocked)
    if (method === 'DELETE' && invoiceIdMatch) {
      const invoice_id = decodeURIComponent(invoiceIdMatch[1]);
      await deleteInvoice(invoice_id);
      return response(204, null);
    }

    // POST /s3/upload-url
    if (method === 'POST' && path === '/s3/upload-url') {
      const { region_country, year_month, filename, contentType } = body;
      const result = await getUploadUrl({ region_country, year_month, filename, contentType });
      return response(200, { 
        ...result,
        requested_by: authResult.user.email,
        generated_at: new Date().toISOString()
      });
    }

    // POST /s3/download-url
    if (method === 'POST' && path === '/s3/download-url') {
      const { key } = body;
      const result = await getDownloadUrl({ key });
      return response(200, { 
        ...result,
        requested_by: authResult.user.email,
        generated_at: new Date().toISOString()
      });
    }
    
    // GET /invoices/{id}/pdf-url - Get PDF URL for specific invoice
    const invoicePdfMatch = path.match(/^\/invoices\/([^\/]+)\/pdf-url$/);
    if (method === 'GET' && invoicePdfMatch) {
      const invoice_id = decodeURIComponent(invoicePdfMatch[1]);
      const result = await getPDFUrl(invoice_id);
      return response(200, { 
        ...result,
        accessed_by: authResult.user.email,
        generated_at: new Date().toISOString()
      });
    }
    
    // GET /invoice-templates/{region}/{template-type}
    const invoiceTemplateMatch = path.match(/^\/invoice-templates\/([^\/]+)\/(.+)$/);
    if (method === 'GET' && invoiceTemplateMatch) {
      const region = decodeURIComponent(invoiceTemplateMatch[1]);
      const template_type = decodeURIComponent(invoiceTemplateMatch[2]);
      const item = await getInvoiceTemplate(region, template_type);
      return response(200, { 
        ...item,
        accessed_by: authResult.user.email,
        accessed_at: new Date().toISOString()
      });
    }
    
    // PATCH /invoice-templates/{region}/{template-type}
    if (method === 'PATCH' && invoiceTemplateMatch) {
      const region = decodeURIComponent(invoiceTemplateMatch[1]);
      const template_type = decodeURIComponent(invoiceTemplateMatch[2]);
      const { templates_text } = body;
      const updated = await updateInvoiceTemplate(region, template_type, templates_text);
      return response(200, { 
        ...updated,
        updated_by: authResult.user.email,
        updated_at: new Date().toISOString()
      });
    }

    // GET /pdf-url/{proxy+} - Handle proxy+ route for PDF URL generation
    if (method === 'GET' && path.startsWith('/pdf-url/')) {
      // Extract the proxy+ part from the path
      const proxyPath = path.replace('/pdf-url/', '');
      console.log(`Processing proxy path: ${proxyPath}`);
      
      // Parse the path: region/year_month/pdf_name
      const pathParts = proxyPath.split('/');
      
      if (pathParts.length < 3) {
        return response(400, { 
          error: 'Invalid path format. Expected: /pdf-url/{region}/{year_month}/{pdf_name}',
          provided_path: proxyPath,
          expected_format: 'region/year_month/pdf_name',
          example: '/pdf-url/HK/202509/Z225010001_HK11'
        });
      }
      
      const region = decodeURIComponent(pathParts[0]);
      const yearMonth = decodeURIComponent(pathParts[1]);
      // Join the remaining parts in case the PDF name contains slashes or special characters
      const pdfName = pathParts.slice(2).map(part => decodeURIComponent(part)).join('/');
      
      console.log(`Parsed parameters: region=${region}, yearMonth=${yearMonth}, pdfName=${pdfName}`);
      
      try {
        const result = await getPDFUrlByPath(region, yearMonth, pdfName);
        return response(200, { 
          ...result,
          accessed_by: authResult.user.email,
          generated_at: new Date().toISOString()
        });
      } catch (error) {
        console.error('PDF URL generation failed:', error);
        const statusCode = error.message.includes('not found') ? 404 : 500;
        return response(statusCode, { 
          error: error.message,
          region,
          year_month: yearMonth,
          pdf_name: pdfName,
          s3_key: `ai-finance-rental/${region}/${yearMonth}/${pdfName}.pdf`,
          bucket: BUCKET
        });
      }
    }

    // 404 - Not Found
    return response(404, { 
      error: 'Not found',
      method,
      path,
      user: authResult.user.email,
      available_endpoints: [
        'GET /invoices',
        'GET /invoices/{id}',
        'GET /invoices/{id}/pdf-url',
        'GET /pdf-url/{region}/{year_month}/{pdf_name}',
        'GET /invoice-templates/{region}/{template_type}',
        'POST /s3/upload-url',
        'POST /s3/download-url'
      ]
    });

  } catch (err) {
    console.error('Error:', err);
    const statusCode = err.message === 'Invoice not found' || 
                      err.message === 'Invoice template not found' || 
                      err.message.includes('PDF file not found') ? 404 : 500;
    return response(statusCode, { error: err.message || 'Internal server error' });
  }
};
