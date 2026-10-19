// Lectura de la cartera des de la Google Sheet publicada que alimentava el
// dashboard funcional. La protecció continua sent la del dashboard.

const crypto = require('crypto');
const SHEET_ID = process.env.GOOGLE_SHEET_ID || '1ZoEGd6xfuPpzpPRa1w2zGY9UstQ1vupSM2PKa88ralE';
const CACHE_MS = 60 * 1000;

const TABS = {
  ldm: { name: 'RESUM BROKER LDM', range: 'A1:M25', hasHeader: true },
  xcb: { name: 'RESUM BROKER XCB', range: 'A1:M12', hasHeader: true },
  fons: { name: 'RESUM FONS ANDORRA', range: 'A1:M10', hasHeader: true },
  fixedIncome: { name: 'RENTA FIXA', range: 'A1:N10', hasHeader: true },
  cash: { name: 'TR.REPUBLIC LDM', range: 'H2:H987', hasHeader: false },
  transactions: { name: 'TR.REPUBLIC LDM', range: 'A1:M180', hasHeader: true },
};

const USD_ETFS = new Set(['BLKC', 'XAID', 'XMME', 'BRIJ', 'XDW0']);

const ASSETS = {
  'Adobe Inc': { ticker: 'ADBE', type: 'Acció', cat: 'Tecnologia EUA' },
  'Molson Coors Beverage Co Class B': { ticker: 'TAP', type: 'Acció', cat: 'Consum bàsic' },
  'adidas AG': { ticker: 'ADS', type: 'Acció', cat: 'Consum discrecional Europa' },
  'PepsiCo Inc': { ticker: 'PEP', type: 'Acció', cat: 'Consum bàsic' },
  'Zoetis Inc': { ticker: 'ZTS', type: 'Acció', cat: 'Salut EUA' },
  'BTC': { ticker: 'BTC', type: 'Cripto', cat: 'Cripto' },
  'ETF Physical Gold': { ticker: 'GOLD', type: 'ETF', cat: 'Or' },
  'ETF BLOCKCHAIN BLKC': { ticker: 'BLKC', type: 'ETF' },
  'SWX:CSEMUS-EUR': { ticker: 'CSEMUS', type: 'ETF' },
  'ETF EUROPE DEFENS DEFS': { ticker: 'DEFS', type: 'ETF' },
  'ETF IA & BIG DATA XAID': { ticker: 'XAID', type: 'ETF' },
  'ETFS MSCI EMERGING XMME': { ticker: 'XMME', type: 'ETF' },
  'ETFS S&P 500 EUR HEDGE IUES': { ticker: 'IUES', type: 'ETF' },
  'SPDR S&P EURO DIVID,ARISTR EUDI': { ticker: 'EUDI', type: 'ETF' },
  'Global X European Infrastructure Development BRIJ': { ticker: 'BRIJ', type: 'ETF' },
  'XTRACKERS WORLD ENERGY XDW0': { ticker: 'XDW0', type: 'ETF' },
  'ISHARES NASDAQ 100 CNDX': { ticker: 'CNDX', type: 'ETF' },
  'ISHARES GLOBAL INFRAESTR.USD DIST. INFR': { ticker: 'INFR', type: 'ETF' }
};

const EXCLUDED_ASSETS = new Set([
  'Amadeus',
  'Repsol SA',
  'Viscofan SA',
  'Puig Brands SA',
  'Ebro Foods SA',
  'Italian Sea Group SpA'
]);

const FUNDS = {
  FR0013314234: { ticker: 'GROUPAMA TRESORERIE', cat: 'Fons monetari' },
  ES0174013021: { ticker: 'CREAND RF', cat: 'Renda fixa' },
  IE00BYX5MX67: { ticker: 'FIDELITY S&P500', cat: 'EUA large cap' },
  IE0007987708: { ticker: 'VG EUROPE', cat: 'Europa desenvolupada' },
  IE0007201266: { ticker: 'VG PACIFIC', cat: 'Pacífic desenvolupat' },
  IE00B3K83P04: { ticker: 'POLAR HC', cat: 'Salut' },
  IE00B03HCZ61: { ticker: 'VG GLOBAL', cat: 'Global' },
  IE0031786142: { ticker: 'VG EM', cat: 'Emergents' },
  IE00B42LF923: { ticker: 'VG SMALL', cat: 'Global small cap' },
  FI0008800511: { ticker: 'EVLI CORP BOND', cat: 'Renda fixa' },
  LU0954602750: { ticker: 'PICTET ST CORP', cat: 'Renda fixa' },
  LU1706854152: { ticker: 'AMUNDI ST CORP', cat: 'Renda fixa' }
};

let memoryCache = null;
let memoryCacheAt = 0;

function value(row, index) {
  return row?.c?.[index]?.v ?? null;
}

function finite(valueToCheck) {
  const parsed = Number(valueToCheck);
  return Number.isFinite(parsed) ? parsed : null;
}

function weeklyChange(currentValue, referenceValue, reportedPct) {
  const current = finite(currentValue);
  const reference = finite(referenceValue);
  const reported = finite(reportedPct);
  const changeValue = current !== null && reference !== null ? current - reference : null;
  // La variació setmanal ha de partir sempre del valor REF SETMANAL.
  // La fórmula informada a la fulla només és un fallback si falta algun import.
  const changePct = changeValue !== null && reference !== 0
    ? (changeValue / reference) * 100
    : reported !== null
      ? reported * 100
      : null;
  return { changeValue, changePct };
}

function weeklyReferenceDate(label) {
  const match = String(label || '').match(/REF\s+SETMANAL\s+(\d{1,2}\/\d{1,2}\/\d{4})/i);
  if (match) return match[1];
  const parsed = parseSheetDate(label);
  return parsed
    ? `${String(parsed.getDate()).padStart(2, '0')}/${String(parsed.getMonth() + 1).padStart(2, '0')}/${parsed.getFullYear()}`
    : null;
}

function money(valueToCheck) {
  if (typeof valueToCheck === 'number') return finite(valueToCheck);
  const normalized = String(valueToCheck || '').replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.');
  return finite(normalized);
}

function parseSheetDate(valueToCheck) {
  const match = String(valueToCheck || '').trim().match(/^(\d{1,2})[-\/](\d{1,2})[-\/](\d{2}|\d{4})$/);
  if (!match) return null;
  const year = Number(match[3].length === 2 ? '20' + match[3] : match[3]);
  const date = new Date(year, Number(match[2]) - 1, Number(match[1]));
  return Number.isNaN(date.getTime()) ? null : date;
}

function calculaCapitalInicialEtf(rows) {
  const firstPurchases = new Map();
  for (const row of rows) {
    const operation = String(value(row, 2) || '').trim();
    const date = parseSheetDate(row?.c?.[1]?.f || value(row, 1));
    const amount = money(value(row, 5));
    if (!date || amount === null || !/compra/i.test(operation) || !/etf/i.test(operation)) continue;
    const key = operation.toLowerCase().replace(/^compra\s+/, '').trim();
    const previous = firstPurchases.get(key);
    if (!previous || date < previous.date) firstPurchases.set(key, { date, amount });
  }
  const purchases = [...firstPurchases.values()];
  if (!purchases.length) return null;
  const firstDate = new Date(Math.min(...purchases.map(item => item.date.getTime())));
  const lastDate = new Date(Math.max(...purchases.map(item => item.date.getTime())));
  const iso = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  return {
    date: iso(firstDate),
    endDate: iso(lastDate),
    value: Math.round(purchases.reduce((sum, item) => sum + item.amount, 0) * 100) / 100,
    purchases: purchases.length,
    source: 'TR.REPLUBIC:LDM · primera compra de cada ETF'
  };
}

function normalizeName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

function parseGviz(text) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Resposta no vàlida de Google Sheets');
  const payload = JSON.parse(text.slice(start, end + 1));
  if (payload.status !== 'ok' || !payload.table) {
    throw new Error(payload.errors?.[0]?.detailed_message || 'Google Sheets no ha retornat dades');
  }
  return payload.table.rows || [];
}

let googleAccessToken = null;
let googleAccessTokenExpiresAt = 0;

function serviceAccountCredentials() {
  const normalizePrivateKey = valueToNormalize => String(valueToNormalize || '')
    .replace(/^['"]|['"]$/g, '')
    .replace(/\\n/g, '\n')
    .trim();
  if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
    try {
      const parsed = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON);
      const privateKey = normalizePrivateKey(parsed.private_key);
      if (parsed.client_email && /^-----BEGIN [A-Z ]+-----/.test(privateKey)) {
        return { client_email: parsed.client_email, private_key: privateKey };
      }
    } catch {
      // Prova la configuració separada de sota.
    }
  }
  const privateKey = normalizePrivateKey(process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY);
  if (process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL && /^-----BEGIN [A-Z ]+-----/.test(privateKey)) {
    return {
      client_email: process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL,
      private_key: privateKey
    };
  }
  return null;
}

function base64urlJson(valueToEncode) {
  return Buffer.from(JSON.stringify(valueToEncode)).toString('base64url');
}

async function fetchGoogleAccessToken() {
  const credentials = serviceAccountCredentials();
  if (!credentials) return null;
  if (googleAccessToken && Date.now() < googleAccessTokenExpiresAt - 60000) return googleAccessToken;

  const now = Math.floor(Date.now() / 1000);
  const header = base64urlJson({ alg: 'RS256', typ: 'JWT' });
  const claim = base64urlJson({
    iss: credentials.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets.readonly',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  });
  const unsigned = `${header}.${claim}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(credentials.private_key, 'base64url');
  const assertion = `${unsigned}.${signature}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion })
  });
  if (!response.ok) throw new Error(`Google OAuth ha retornat HTTP ${response.status}`);
  const payload = await response.json();
  if (!payload.access_token) throw new Error('Google OAuth no ha retornat cap token');
  googleAccessToken = payload.access_token;
  googleAccessTokenExpiresAt = Date.now() + Number(payload.expires_in || 3600) * 1000;
  return googleAccessToken;
}

function rowsFromValues(values) {
  return (values || []).map(row => ({ c: row.map(cell => ({ v: cell })) }));
}

async function fetchTabFromSheetsApi(tab, sheetId) {
  const token = await fetchGoogleAccessToken();
  if (!token) return null;
  const sheetName = tab.name.replace(/'/g, "''");
  const range = `'${sheetName}'!${tab.range}`;
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${sheetId}/values/${encodeURIComponent(range)}?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=FORMATTED_STRING`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Google Sheets API ha retornat HTTP ${response.status}`);
  const payload = await response.json();
  const values = payload.values || [];
  return rowsFromValues(tab.hasHeader ? values.slice(1) : values);
}

async function fetchTab(tab, sheetId = SHEET_ID) {
  const query = new URLSearchParams({ tqx: 'out:json', sheet: tab.name, range: tab.range });
  const url = `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?${query}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const authenticatedRows = await fetchTabFromSheetsApi(tab, sheetId);
    if (authenticatedRows) return authenticatedRows;
    const response = await fetch(url, { signal: controller.signal, headers: { 'User-Agent': 'cartera-dashboard/1.0' } });
    if (!response.ok) throw new Error(`Google Sheets ha retornat HTTP ${response.status}`);
    return parseGviz(await response.text());
  } finally {
    clearTimeout(timeout);
  }
}

function brokerPosition(row) {
  const originalName = normalizeName(value(row, 0));
  if (!originalName || originalName.toUpperCase() === 'TOTAL') return null;
  if (EXCLUDED_ASSETS.has(originalName)) return null;

  const asset = ASSETS[originalName];
  if (!asset) throw new Error(`Actiu desconegut a la fulla: "${originalName}"`);

  return {
    ticker: asset.ticker,
    name: originalName,
    type: asset.type,
    cat: asset.cat,
    shares: finite(value(row, 1)),
    costPrice: finite(value(row, 2)),
    costTotal: finite(value(row, 3)),
    price: finite(value(row, 4)),
    valueTotal: finite(value(row, 6)),
    periodChangePct: finite(value(row, 11)) === null ? null : finite(value(row, 11)) * 100,
    periodChangeValue: finite(value(row, 12)),
    periodLabel: 'Avui',
    periodApproximate: USD_ETFS.has(asset.ticker),
    cur: '€'
  };
}

function fundPosition(row, { referenceLabel = '' } = {}) {
  const isin = normalizeName(value(row, 1));
  const originalName = normalizeName(value(row, 2));
  if (!isin || !originalName) return null;

  const asset = FUNDS[isin];
  if (!asset) throw new Error(`Fons desconegut a la fulla: "${isin}"`);

  // La pestanya viva té ara les participacions/preu actuals a E/G i el
  // valor actual a M; mantenim el format anterior (D/F/K/L/M) per no trencar
  // les dades històriques o les proves existents.
  const isLatestSummaryLayout = finite(value(row, 9)) !== null
    && finite(value(row, 10)) !== null
    && finite(value(row, 4)) !== null
    && finite(value(row, 6)) !== null;
  const isCurrentLayout = finite(value(row, 12)) !== null
    && finite(value(row, 4)) !== null
    && finite(value(row, 6)) !== null
    && (Math.abs(finite(value(row, 12))) > 1
      || (finite(value(row, 12)) === 0 && finite(value(row, 11)) === 0));
  const shares = isLatestSummaryLayout || isCurrentLayout ? finite(value(row, 4)) : finite(value(row, 3));
  const costPrice = isLatestSummaryLayout || isCurrentLayout ? finite(value(row, 5)) : finite(value(row, 4));
  const price = isLatestSummaryLayout || isCurrentLayout ? finite(value(row, 6)) : finite(value(row, 5));
  const costTotal = (isLatestSummaryLayout || isCurrentLayout) && shares !== null && costPrice !== null
    ? shares * costPrice
    : finite(value(row, 6));
  const monthReferenceValue = isLatestSummaryLayout ? finite(value(row, 8)) : isCurrentLayout ? finite(value(row, 10)) : finite(value(row, 8));
  const currentValue = isLatestSummaryLayout ? finite(value(row, 9)) : isCurrentLayout ? finite(value(row, 12)) : finite(value(row, 10)) ?? finite(value(row, 9));
  const weeklyReferenceValue = finite(value(row, 11));
  const weekly = weeklyChange(currentValue, isLatestSummaryLayout ? monthReferenceValue : weeklyReferenceValue, isLatestSummaryLayout || isCurrentLayout ? null : value(row, 12));

  return {
    ticker: asset.ticker,
    name: originalName,
    isin,
    type: 'Fons',
    cat: asset.cat,
    shares,
    costPrice,
    price,
    costTotal,
    valueTotal: currentValue,
    monthChangePct: !isLatestSummaryLayout && monthReferenceValue !== null && currentValue !== null
      ? (currentValue / monthReferenceValue - 1) * 100
      : null,
    monthChangeValue: !isLatestSummaryLayout && monthReferenceValue !== null && currentValue !== null
      ? currentValue - monthReferenceValue
      : null,
    monthPeriodLabel: isLatestSummaryLayout ? null : 'Mes fins avui',
    periodChangePct: weekly.changePct,
    periodChangeValue: weekly.changeValue,
    periodLabel: isLatestSummaryLayout ? 'Període' : 'Setmana',
    periodReferenceLabel: referenceLabel || null,
    periodReferenceDate: weeklyReferenceDate(referenceLabel),
    periodApproximate: false,
    cur: '€'
  };
}

function fixedIncomePosition(row, { referenceLabel = '' } = {}) {
  const isin = normalizeName(value(row, 1));
  const originalName = normalizeName(value(row, 2));
  if (!isin || !originalName) return null;

  const asset = FUNDS[isin];
  if (!asset || asset.cat !== 'Renda fixa') throw new Error(`Fons de renda fixa desconegut a la fulla: "${isin}"`);

  const currentValue = finite(value(row, 11)) ?? finite(value(row, 10));
  const weekly = weeklyChange(currentValue, value(row, 12), value(row, 13));

  return {
    ticker: asset.ticker,
    name: originalName,
    isin,
    type: 'R. Fixa',
    cat: asset.cat,
    shares: finite(value(row, 3)),
    costPrice: finite(value(row, 4)),
    costTotal: finite(value(row, 5)),
    price: finite(value(row, 6)),
    valueTotal: currentValue,
    periodChangePct: weekly.changePct,
    periodChangeValue: weekly.changeValue,
    periodLabel: 'Setmana',
    periodReferenceLabel: referenceLabel || null,
    periodReferenceDate: weeklyReferenceDate(referenceLabel),
    periodApproximate: false,
    cur: '€'
  };
}

/* Legacy historical positions are intentionally not loaded. */
/* function historicalFixedIncomePosition(row, dateColumns) {
  const name = normalizeName(value(row, 20));
  const isin = normalizeName(value(row, 21));
  if (!name || !isin) return null;

  const asset = FUNDS[isin];
  if (!asset || !['FI0008800511', 'LU0954602750', 'LU1706854152'].includes(isin)) return null;

  const observations = dateColumns
    .map(({ index, date }) => ({ date, amount: money(value(row, index)) }))
    .filter(observation => observation.amount !== null);
  if (!observations.length) return null;

  const initial = observations[0];
  const latest = observations[observations.length - 1];
  const iso = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
  return {
    ticker: asset.ticker,
    name,
    isin,
    type: 'Fons',
    cat: asset.cat,
    shares: null,
    costPrice: null,
    costTotal: initial.amount,
    price: null,
    valueTotal: latest.amount,
    periodChangePct: null,
    periodChangeValue: null,
    periodLabel: null,
    periodApproximate: false,
    cur: '€',
    date: iso(latest.date)
  };
} */

async function loadSheetPortfolio({ force = false } = {}) {
  const now = Date.now();
  if (!force && memoryCache && now - memoryCacheAt < CACHE_MS) return memoryCache;

  const [ldmRows, xcbRows, fundRows, fixedIncomeRows, cashRows, transactionRows] = await Promise.all([
    fetchTab(TABS.ldm),
    fetchTab(TABS.xcb),
    fetchTab(TABS.fons),
    fetchTab(TABS.fixedIncome),
    fetchTab(TABS.cash),
    fetchTab(TABS.transactions)
  ]);

  const fundReferenceLabel = normalizeName(value(fundRows[0], 11));
  const fixedIncomeReferenceLabel = normalizeName(value(fixedIncomeRows[0], 12));

  const currentPositions = [
    // Google Visualization API retorna les capçaleres a `table.cols`; `rows`
    // ja conté només les files de dades. No s'ha d'ometre la primera fila.
    ...ldmRows.map(brokerPosition),
    ...xcbRows.map(brokerPosition),
    // Els fons i la renda fixa són classes separades al selector del dashboard.
    ...fundRows.map(row => fundPosition(row, { referenceLabel: fundReferenceLabel })),
    ...fixedIncomeRows.map(row => fixedIncomePosition(row, { referenceLabel: fixedIncomeReferenceLabel }))
  ]
    .filter(Boolean)
    .filter(position => ['ETF', 'Fons', 'R. Fixa', 'Acció', 'Cripto'].includes(position.type))
    .filter(position => position.valueTotal !== null && position.valueTotal > 0);
  const cashRowsValue = [...cashRows].reverse()
    .map(row => value(row, 0))
    .map(money)
    .find(item => item !== null) ?? null;
  const positions = currentPositions;

  const configuredCashValue = finite(process.env.CASH_VALUE_EUR);
  // Google retorna H133 amb el format visible europeu, per exemple
  // «60.122,08 €»; money() el converteix sense perdre decimals.
  const cashValue = configuredCashValue ?? cashRowsValue;
  if (cashValue === null) throw new Error('La pestanya TR.REPUBLIC LDM no conté cap saldo d’efectiu vàlid');

  const tickers = positions.map(position => position.ticker);
  if (new Set(tickers).size !== tickers.length) {
    throw new Error('La fulla conté tickers duplicats');
  }

  memoryCache = {
    positions,
    cashValue: Math.round(cashValue * 100) / 100,
    initialInvestmentByType: { ETF: calculaCapitalInicialEtf(transactionRows) },
    syncedAt: new Date().toISOString(),
    source: 'Google Sheets'
  };
  memoryCacheAt = now;
  return memoryCache;
}

module.exports = {
  SHEET_ID,
  loadSheetPortfolio,
  brokerPosition,
  fundPosition,
  fixedIncomePosition
};
