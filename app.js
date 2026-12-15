'use strict';

/* ---------- Storage ---------- */

const LS = {
  deals: 'rda.deals.v1',
  defaults: 'rda.defaults.v1',
  targets: 'rda.targets.v1',
  draft: 'rda.draft.v1',
};

const PROPERTY_KEYS = ['address', 'notes', 'price', 'rent', 'otherIncome', 'beds', 'baths', 'sqft',
  'taxes', 'insurance', 'hoa', 'utilities', 'rehab'];
const ASSUMPTION_KEYS = ['downPct', 'rate', 'term', 'closingPct', 'vacancyPct', 'mgmtPct', 'maintPct', 'capexPct'];
const ALL_KEYS = [...PROPERTY_KEYS, ...ASSUMPTION_KEYS];

const FACTORY_DEFAULTS = { downPct: 25, rate: 7, term: 30, closingPct: 3, vacancyPct: 6, mgmtPct: 9, maintPct: 5, capexPct: 5 };
const FACTORY_TARGETS = { cashFlow: 200, coc: 8, cap: 6, dscr: 1.25, onePct: 1 };

function load(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}
function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or disabled */ }
}

let deals = load(LS.deals, []);
if (!Array.isArray(deals)) deals = [];
let defaults = { ...FACTORY_DEFAULTS, ...load(LS.defaults, {}) };
let targets = { ...FACTORY_TARGETS, ...load(LS.targets, {}) };
let currentId = null;
let selected = new Set();
let sort = { key: 'savedAt', dir: -1 };

/* ---------- Helpers ---------- */

const $ = (s, r = document) => r.querySelector(s);
const n = v => {
  const x = parseFloat(v);
  return Number.isFinite(x) ? x : 0;
};
const isNum = v => v != null && Number.isFinite(v);
const moneyFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const money = v => (isNum(v) ? moneyFmt.format(Math.round(v)).replace('-$0', '$0') : '—');
const pct = (v, d = 1) => (isNum(v) ? `${v.toFixed(d)}%` : '—');
const fixed = d => v => (isNum(v) ? v.toFixed(d) : '—');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/* ---------- Calculations ---------- */

function monthlyPayment(loan, annualRatePct, years) {
  const nper = years * 12;
  if (loan <= 0 || nper <= 0) return 0;
  const r = annualRatePct / 100 / 12;
  return r > 0 ? (loan * r) / (1 - Math.pow(1 + r, -nper)) : loan / nper;
}

function compute(d) {
  const price = n(d.price);
  const rent = n(d.rent);
  const gross = rent + n(d.otherIncome);

  const down = price * Math.min(n(d.downPct), 100) / 100;
  const loan = Math.max(price - down, 0);
  const pi = monthlyPayment(loan, n(d.rate), n(d.term));

  const vacancy = gross * n(d.vacancyPct) / 100;
  const egi = gross - vacancy;
  const mgmt = egi * n(d.mgmtPct) / 100;
  const maint = gross * n(d.maintPct) / 100;
  const capex = gross * n(d.capexPct) / 100;
  const taxes = n(d.taxes) / 12;
  const insurance = n(d.insurance) / 12;
  const hoa = n(d.hoa);
  const utilities = n(d.utilities);
  const opex = taxes + insurance + hoa + utilities + mgmt + maint + capex;
  const noi = egi - opex;
  const cashFlow = noi - pi;

  const closing = price * n(d.closingPct) / 100;
  const rehab = n(d.rehab);
  const cashNeeded = down + closing + rehab;

  return {
    valid: price > 0 && rent > 0,
    price, rent, gross, down, loan, pi, vacancy, egi, mgmt, maint, capex,
    taxes, insurance, hoa, utilities, opex, noi, cashFlow, closing, rehab, cashNeeded,
    cap: price > 0 ? (noi * 12) / price * 100 : null,
    coc: cashNeeded > 0 ? (cashFlow * 12) / cashNeeded * 100 : null,
    dscr: pi > 0 ? noi / pi : null,
    onePct: price > 0 ? rent / price * 100 : null,
    grm: gross > 0 ? price / (gross * 12) : null,
    expenseRatio: gross > 0 ? (opex + vacancy) / gross * 100 : null,
    fiftyCashFlow: gross * 0.5 - pi,
    breakEven: gross > 0 ? (opex + pi) / gross * 100 : null,
  };
}

function grade(key, v) {
  if (!isNum(v)) return 'na';
  switch (key) {
    case 'coc': case 'cap': case 'onePct': case 'dscr':
      return v >= targets[key] ? 'good' : v >= targets[key] * 0.75 ? 'ok' : 'bad';
    case 'cashFlow':
      return v >= targets.cashFlow ? 'good' : v >= 0 ? 'ok' : 'bad';
    case 'expenseRatio':
      return v <= 50 ? 'good' : v <= 60 ? 'ok' : 'bad';
    case 'breakEven':
      return v <= 85 ? 'good' : v <= 95 ? 'ok' : 'bad';
    default:
      return 'na';
  }
}

const TARGET_KEYS = ['cashFlow', 'coc', 'cap', 'dscr', 'onePct'];

function score(m) {
  const graded = TARGET_KEYS.map(k => grade(k, m[k])).filter(g => g !== 'na');
  const passed = graded.filter(g => g === 'good').length;
  return { passed, total: graded.length };
}

function verdictFor(m) {
  const { passed, total } = score(m);
  if (!total) return { cls: 'na', text: 'Not enough data' };
  if (passed === total) return { cls: 'good', text: 'Strong deal' };
  if (passed >= Math.ceil(total * 0.6) && m.cashFlow >= 0) return { cls: 'ok', text: 'Worth a closer look' };
  return { cls: 'bad', text: "Doesn't meet your criteria" };
}

const METRICS = [
  { key: 'cashFlow', label: 'Monthly cash flow', fmt: money, target: () => `Target ≥ ${money(targets.cashFlow)}` },
  { key: 'coc', label: 'Cash-on-cash return', fmt: v => pct(v), target: () => `Target ≥ ${targets.coc}%` },
  { key: 'cap', label: 'Cap rate', fmt: v => pct(v, 2), target: () => `Target ≥ ${targets.cap}%` },
  { key: 'dscr', label: 'DSCR', fmt: fixed(2), target: () => `Target ≥ ${targets.dscr}`, empty: 'No loan' },
  { key: 'onePct', label: 'Rent-to-price (1% rule)', fmt: v => pct(v, 2), target: () => `Target ≥ ${targets.onePct}%` },
  { key: 'grm', label: 'Gross rent multiplier', fmt: fixed(1), target: () => 'Lower is better' },
  { key: 'expenseRatio', label: 'Expense ratio (50% rule)', fmt: v => pct(v, 0), target: () => 'Target ≤ 50% of rent' },
  { key: 'breakEven', label: 'Break-even occupancy', fmt: v => pct(v, 0), target: () => 'Target ≤ 85%' },
];

/* ---------- Form ---------- */

const form = $('#dealForm');

function readForm() {
  const d = {};
  for (const k of ALL_KEYS) d[k] = form.elements[k].value;
  return d;
}

function fillForm(d) {
  for (const k of ALL_KEYS) form.elements[k].value = d[k] ?? '';
}

function blankDeal() {
  const d = {};
  for (const k of PROPERTY_KEYS) d[k] = '';
  for (const k of ASSUMPTION_KEYS) d[k] = defaults[k];
  return d;
}

function updateZillowLink() {
  const addr = form.elements.address.value.trim();
  const link = $('#zillowLink');
  if (!addr) {
    link.removeAttribute('href');
    link.classList.add('disabled');
    link.setAttribute('aria-disabled', 'true');
    return;
  }
  const slug = addr.replace(/[^\w\s,#-]/g, '').replace(/[\s,#]+/g, '-').replace(/-+$/, '');
  link.href = `https://www.zillow.com/homes/${encodeURIComponent(slug)}_rb/`;
  link.classList.remove('disabled');
  link.removeAttribute('aria-disabled');
}

function updateEditingState() {
  const deal = deals.find(x => x.id === currentId);
  if (!deal) currentId = null;
  $('#editingLabel').textContent = deal ? `Editing saved deal` : 'New deal';
  $('#saveBtn').textContent = deal ? 'Update deal' : 'Save deal';
  $('#saveAsNewBtn').hidden = !deal;
}

/* ---------- Results rendering ---------- */

function renderResults() {
  const d = readForm();
  const m = compute(d);
  store(LS.draft, { id: currentId, deal: d });

  const verdictEl = $('#verdict');
  const metricsEl = $('#metrics');

  if (!m.valid) {
    verdictEl.className = 'verdict na';
    verdictEl.textContent = 'Enter a price and monthly rent to see the analysis.';
    metricsEl.innerHTML = '';
    $('#breakdown').innerHTML = '';
    $('#cashTable').innerHTML = '';
    return;
  }

  const v = verdictFor(m);
  const s = score(m);
  verdictEl.className = `verdict ${v.cls}`;
  verdictEl.innerHTML = `${esc(v.text)}<span class="sub">Meets ${s.passed} of ${s.total} of your targets</span>`;

  metricsEl.innerHTML = METRICS.map(x => {
    const val = m[x.key];
    const g = grade(x.key, val);
    const shown = !isNum(val) && x.empty ? x.empty : x.fmt(val);
    return `<div class="metric ${g}">
      <div class="label">${esc(x.label)}</div>
      <div class="value">${esc(shown)}</div>
      <div class="target">${esc(x.target())}</div>
    </div>`;
  }).join('');

  const rows = [
    ['Gross rent + other income', m.gross],
    ['Vacancy', -m.vacancy, 'sub'],
    ['Effective income', m.egi, 'total'],
    ['Property tax', -m.taxes, 'sub'],
    ['Insurance', -m.insurance, 'sub'],
    ['HOA', -m.hoa, 'sub'],
    ['Utilities', -m.utilities, 'sub'],
    ['Management', -m.mgmt, 'sub'],
    ['Maintenance', -m.maint, 'sub'],
    ['CapEx reserve', -m.capex, 'sub'],
    ['Net operating income (NOI)', m.noi, 'total'],
    ['Mortgage (principal + interest)', -m.pi, 'sub'],
    ['Cash flow', m.cashFlow, 'total'],
  ];
  $('#breakdown').innerHTML =
    '<tr><th></th><th>Monthly</th><th>Annual</th></tr>' +
    rows.map(([label, val, cls]) => {
      const tone = cls === 'total' && val < 0 ? 'neg' : cls === 'total' && label === 'Cash flow' ? 'pos' : '';
      return `<tr class="${cls || ''}"><td>${esc(label)}</td>` +
        `<td class="num ${tone}">${money(val)}</td><td class="num ${tone}">${money(val * 12)}</td></tr>`;
    }).join('');

  $('#cashTable').innerHTML = [
    ['Down payment', m.down],
    ['Closing costs', m.closing],
    ['Up-front repairs', m.rehab],
    ['Total cash needed', m.cashNeeded, 'total'],
    ['Loan amount', m.loan, 'sub'],
  ].map(([label, val, cls]) =>
    `<tr class="${cls || ''}"><td>${esc(label)}</td><td class="num">${money(val)}</td></tr>`).join('');
}

/* ---------- Saved deals ---------- */

function persistDeals() {
  store(LS.deals, deals);
  $('#dealCount').textContent = deals.length;
}

function saveDeal(asNew) {
  const d = readForm();
  if (!n(d.price) && !d.address.trim()) {
    alert('Enter at least an address or a price before saving.');
    return;
  }
  const now = Date.now();
  if (currentId && !asNew) {
    const i = deals.findIndex(x => x.id === currentId);
    if (i >= 0) deals[i] = { ...deals[i], ...d, updatedAt: now };
  } else {
    currentId = uid();
    deals.push({ id: currentId, ...d, savedAt: now, updatedAt: now });
  }
  persistDeals();
  updateEditingState();
  renderDeals();
  renderCompare();
  renderResults();
}

function openDeal(id) {
  const deal = deals.find(x => x.id === id);
  if (!deal) return;
  currentId = id;
  fillForm(deal);
  updateZillowLink();
  updateEditingState();
  renderResults();
  renderDeals();
  document.getElementById('analyze').scrollIntoView({ behavior: 'smooth' });
}

function deleteDeal(id) {
  const deal = deals.find(x => x.id === id);
  if (!deal) return;
  if (!confirm(`Delete "${deal.address || 'Untitled deal'}"?`)) return;
  deals = deals.filter(x => x.id !== id);
  selected.delete(id);
  if (currentId === id) currentId = null;
  persistDeals();
  updateEditingState();
  renderDeals();
  renderCompare();
}

function newDeal() {
  currentId = null;
  fillForm(blankDeal());
  updateZillowLink();
  updateEditingState();
  renderResults();
  renderDeals();
  form.elements.address.focus();
}

const DEAL_COLUMNS = [
  { key: 'address', label: 'Address', cls: 'addr', get: (d) => d.address || 'Untitled deal', fmt: v => esc(v) },
  { key: 'price', label: 'Price', get: (d, m) => m.price, fmt: money },
  { key: 'rent', label: 'Rent', get: (d, m) => m.rent, fmt: money },
  { key: 'cashFlow', label: 'Cash flow', get: (d, m) => m.cashFlow, fmt: money, graded: true },
  { key: 'coc', label: 'CoC', get: (d, m) => m.coc, fmt: v => pct(v), graded: true },
  { key: 'cap', label: 'Cap', get: (d, m) => m.cap, fmt: v => pct(v, 2), graded: true },
  { key: 'dscr', label: 'DSCR', get: (d, m) => m.dscr, fmt: fixed(2), graded: true },
  { key: 'onePct', label: 'Rent/price', get: (d, m) => m.onePct, fmt: v => pct(v, 2), graded: true },
  { key: 'score', label: 'Score', get: (d, m) => (m.valid ? score(m).passed : null), fmt: null },
  { key: 'savedAt', label: 'Saved', get: d => d.savedAt, fmt: v => (v ? new Date(v).toLocaleDateString() : '—') },
];

function renderDeals() {
  const table = $('#dealTable');
  $('#noDeals').hidden = deals.length > 0;
  $('#dealCount').textContent = deals.length;
  if (!deals.length) {
    table.innerHTML = '';
    updateCompareBtn();
    return;
  }

  const rows = deals.map(d => {
    const m = compute(d);
    const vals = {};
    for (const c of DEAL_COLUMNS) vals[c.key] = c.get(d, m);
    return { d, m, vals };
  });
  rows.sort((a, b) => {
    const x = a.vals[sort.key], y = b.vals[sort.key];
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    if (typeof x === 'string') return x.localeCompare(y) * sort.dir;
    return (x - y) * sort.dir;
  });

  const arrow = k => (sort.key === k ? (sort.dir > 0 ? ' ▲' : ' ▼') : '');
  const head = '<thead><tr><th class="nosort"></th>' +
    DEAL_COLUMNS.map(c => `<th data-sort="${c.key}" class="${c.cls || ''}">${esc(c.label)}${arrow(c.key)}</th>`).join('') +
    '<th class="nosort"></th></tr></thead>';

  const body = rows.map(({ d, m, vals }) => {
    const cells = DEAL_COLUMNS.map(c => {
      const v = vals[c.key];
      if (c.key === 'score') {
        if (!m.valid) return '<td><span class="badge na">—</span></td>';
        const s = score(m);
        const cls = verdictFor(m).cls;
        return `<td><span class="badge ${cls}">${s.passed}/${s.total}</span></td>`;
      }
      const g = c.graded && m.valid ? `cell-${grade(c.key, v)}` : '';
      return `<td class="${c.cls || ''} ${g}" ${c.key === 'address' ? `title="${esc(v)}"` : ''}>${c.fmt(v)}</td>`;
    }).join('');
    return `<tr class="${d.id === currentId ? 'current' : ''}">
      <td><input type="checkbox" data-select="${esc(d.id)}" aria-label="Select for comparison" ${selected.has(d.id) ? 'checked' : ''}></td>
      ${cells}
      <td><button type="button" class="btn secondary small" data-open="${esc(d.id)}">Open</button>
          <button type="button" class="btn ghost small danger" data-delete="${esc(d.id)}">Delete</button></td>
    </tr>`;
  }).join('');

  table.innerHTML = head + `<tbody>${body}</tbody>`;
  updateCompareBtn();
}

function updateCompareBtn() {
  for (const id of [...selected]) if (!deals.some(d => d.id === id)) selected.delete(id);
  const btn = $('#compareBtn');
  btn.textContent = `Compare selected (${selected.size})`;
  btn.disabled = selected.size < 2;
}

/* ---------- Comparison ---------- */

const COMPARE_ROWS = [
  { label: 'Price', get: m => m.price, fmt: money },
  { label: 'Monthly rent', get: m => m.rent, fmt: money },
  { label: 'Cash needed', get: m => m.cashNeeded, fmt: money, better: -1 },
  { label: 'NOI / mo', get: m => m.noi, fmt: money, better: 1 },
  { label: 'Cash flow / mo', get: m => m.cashFlow, fmt: money, better: 1 },
  { label: 'Cash-on-cash', get: m => m.coc, fmt: v => pct(v), better: 1 },
  { label: 'Cap rate', get: m => m.cap, fmt: v => pct(v, 2), better: 1 },
  { label: 'DSCR', get: m => m.dscr, fmt: fixed(2), better: 1 },
  { label: 'Rent-to-price', get: m => m.onePct, fmt: v => pct(v, 2), better: 1 },
  { label: 'GRM', get: m => m.grm, fmt: fixed(1), better: -1 },
  { label: 'Expense ratio', get: m => m.expenseRatio, fmt: v => pct(v, 0), better: -1 },
  { label: 'Break-even occupancy', get: m => m.breakEven, fmt: v => pct(v, 0), better: -1 },
  { label: 'Targets met', get: m => (m.valid ? score(m).passed : null), fmt: v => (isNum(v) ? String(v) : '—'), better: 1 },
];

let comparing = false;

function renderCompare() {
  const panel = $('#comparePanel');
  const list = deals.filter(d => selected.has(d.id));
  if (!comparing || list.length < 2) {
    panel.hidden = true;
    comparing = comparing && list.length >= 2;
    return;
  }
  panel.hidden = false;
  const ms = list.map(d => compute(d));
  const head = '<thead><tr><th></th>' +
    list.map(d => `<th>${esc(d.address || 'Untitled deal')}</th>`).join('') + '</tr></thead>';
  const body = COMPARE_ROWS.map(r => {
    const vals = ms.map(r.get);
    let best = null;
    if (r.better) {
      const nums = vals.filter(isNum);
      if (nums.length > 1) best = r.better > 0 ? Math.max(...nums) : Math.min(...nums);
    }
    return `<tr><td>${esc(r.label)}</td>` +
      vals.map(v => `<td class="${best !== null && v === best ? 'best' : ''}">${r.fmt(v)}</td>`).join('') + '</tr>';
  }).join('');
  $('#compareTable').innerHTML = head + `<tbody>${body}</tbody>`;
}

/* ---------- Export / import ---------- */

function exportDeals() {
  const blob = new Blob([JSON.stringify({ app: 'rental-deal-analyzer', version: 1, exportedAt: new Date().toISOString(), deals }, null, 2)],
    { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `rental-deals-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function importDeals(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      const incoming = Array.isArray(data) ? data : data.deals;
      if (!Array.isArray(incoming)) throw new Error('No deals found in file.');
      let added = 0, updated = 0;
      for (const raw of incoming) {
        if (!raw || typeof raw !== 'object') continue;
        const clean = { id: typeof raw.id === 'string' ? raw.id : uid(), savedAt: n(raw.savedAt) || Date.now(), updatedAt: n(raw.updatedAt) || Date.now() };
        for (const k of ALL_KEYS) clean[k] = raw[k] == null ? '' : String(raw[k]);
        const i = deals.findIndex(d => d.id === clean.id);
        if (i >= 0) { deals[i] = clean; updated++; } else { deals.push(clean); added++; }
      }
      persistDeals();
      renderDeals();
      renderCompare();
      alert(`Imported ${added} new deal(s), updated ${updated}.`);
    } catch (e) {
      alert(`Could not import: ${e.message}`);
    }
  };
  reader.readAsText(file);
}

/* ---------- Settings ---------- */

const settingsDialog = $('#settings');
const settingsForm = $('#settingsForm');

function fillSettings(t, d) {
  for (const k of Object.keys(FACTORY_TARGETS)) $(`#t_${k}`).value = t[k];
  for (const k of ASSUMPTION_KEYS) $(`#d_${k}`).value = d[k];
}

$('#openSettings').addEventListener('click', () => {
  fillSettings(targets, defaults);
  settingsDialog.showModal();
});
$('#resetSettings').addEventListener('click', () => fillSettings(FACTORY_TARGETS, FACTORY_DEFAULTS));
settingsDialog.addEventListener('close', () => {
  if (settingsDialog.returnValue !== 'save') return;
  for (const k of Object.keys(FACTORY_TARGETS)) {
    const v = parseFloat($(`#t_${k}`).value);
    targets[k] = Number.isFinite(v) ? v : FACTORY_TARGETS[k];
  }
  for (const k of ASSUMPTION_KEYS) {
    const v = parseFloat($(`#d_${k}`).value);
    defaults[k] = Number.isFinite(v) ? v : FACTORY_DEFAULTS[k];
  }
  store(LS.targets, targets);
  store(LS.defaults, defaults);
  renderResults();
  renderDeals();
  renderCompare();
});

/* ---------- Events ---------- */

form.addEventListener('input', e => {
  if (e.target.name === 'address') updateZillowLink();
  renderResults();
});
form.addEventListener('submit', e => {
  e.preventDefault();
  saveDeal(false);
});
$('#saveAsNewBtn').addEventListener('click', () => saveDeal(true));
$('#newDealBtn').addEventListener('click', newDeal);

$('#dealTable').addEventListener('click', e => {
  const t = e.target;
  if (t.dataset.open) openDeal(t.dataset.open);
  else if (t.dataset.delete) deleteDeal(t.dataset.delete);
  else if (t.dataset.sort) {
    const k = t.dataset.sort;
    sort = sort.key === k ? { key: k, dir: -sort.dir } : { key: k, dir: k === 'address' ? 1 : -1 };
    renderDeals();
  }
});
$('#dealTable').addEventListener('change', e => {
  const id = e.target.dataset.select;
  if (!id) return;
  if (e.target.checked) {
    if (selected.size >= 4) {
      e.target.checked = false;
      alert('You can compare up to 4 deals at a time.');
      return;
    }
    selected.add(id);
  } else {
    selected.delete(id);
  }
  updateCompareBtn();
  if (comparing) renderCompare();
});
$('#compareBtn').addEventListener('click', () => {
  comparing = true;
  renderCompare();
  $('#comparePanel').scrollIntoView({ behavior: 'smooth' });
});
$('#closeCompare').addEventListener('click', () => {
  comparing = false;
  renderCompare();
});
$('#exportBtn').addEventListener('click', exportDeals);
$('#importFile').addEventListener('change', e => {
  const file = e.target.files[0];
  if (file) importDeals(file);
  e.target.value = '';
});

/* ---------- Start ---------- */

(function init() {
  const draft = load(LS.draft, null);
  if (draft && draft.deal) {
    fillForm({ ...blankDeal(), ...draft.deal });
    currentId = deals.some(d => d.id === draft.id) ? draft.id : null;
  } else {
    fillForm(blankDeal());
  }
  updateZillowLink();
  updateEditingState();
  renderResults();
  renderDeals();
})();
