import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const TOOLS = 'C:/Users/User/AppData/Roaming/npm/node_modules/firebase-tools/lib';
const auth = require(`${TOOLS}/auth.js`);
const { requireAuth } = require(`${TOOLS}/requireAuth.js`);
const PROJECT = 'ro-price-brycee1628';
const ROOT = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

async function accessToken() {
  const account = auth.getGlobalDefaultAccount();
  if (!account) throw new Error('請先執行 firebase login');
  await requireAuth({ project: PROJECT, user: account.user, tokens: account.tokens });
  const token = await auth.getAccessToken(account.tokens.refresh_token, [
    'https://www.googleapis.com/auth/cloud-platform',
    'https://www.googleapis.com/auth/firebase',
  ]);
  if (!token?.access_token) throw new Error('無法取得 Firebase 寫入權限');
  return token.access_token;
}

function encode(value) {
  if (value == null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') {
    return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  }
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === 'object') {
    const fields = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) fields[k] = encode(v);
    }
    return { mapValue: { fields } };
  }
  throw new Error(`不支援的欄位型別: ${typeof value}`);
}

function decode(value) {
  if (!value || typeof value !== 'object') return null;
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(decode);
  if ('mapValue' in value) {
    const out = {};
    for (const [k, v] of Object.entries(value.mapValue.fields || {})) out[k] = decode(v);
    return out;
  }
  return null;
}

async function api(token, path, options = {}) {
  const res = await fetch(`${ROOT}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.error?.message || `Firestore ${res.status}`);
  return data;
}

export async function listDocs(collection) {
  const token = await accessToken();
  const docs = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({ pageSize: '300' });
    if (pageToken) q.set('pageToken', pageToken);
    const data = await api(token, `/${collection}?${q}`);
    for (const doc of data.documents || []) {
      const id = doc.name.split('/').pop();
      const fields = {};
      for (const [k, v] of Object.entries(doc.fields || {})) fields[k] = decode(v);
      docs.push({ id, ...fields });
    }
    pageToken = data.nextPageToken || '';
  } while (pageToken);
  return docs;
}

export async function commitWrites(writes) {
  const token = await accessToken();
  for (let i = 0; i < writes.length; i += 400) {
    await api(token, ':commit', {
      method: 'POST',
      body: JSON.stringify({ writes: writes.slice(i, i + 400) }),
    });
  }
}

export function setDoc(collection, id, data) {
  const fields = {};
  for (const [k, v] of Object.entries(data)) fields[k] = encode(v);
  return {
    update: {
      name: `projects/${PROJECT}/databases/(default)/documents/${collection}/${id}`,
      fields,
    },
  };
}

export function deleteDoc(collection, id) {
  return {
    delete: `projects/${PROJECT}/databases/(default)/documents/${collection}/${id}`,
  };
}
