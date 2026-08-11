/* ===========================================================
   M&M Party Ledger — app.js
   Talks to the Apps Script web app (see config.js) and renders
   the customer ledger, vendor ledger, and job-tracking views.
   =========================================================== */

const main = document.getElementById('main');
const modalRoot = document.getElementById('modal-root');
const toastRoot = document.getElementById('toast-root');

// ---------- API ----------

const api = {
  async get(action, params = {}) {
    const url = new URL(API_URL);
    url.searchParams.set('action', action);
    Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
    const res = await fetch(url.toString());
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Request failed');
    return json.data;
  },
  async post(action, data = {}) {
    // text/plain avoids a CORS preflight, which Apps Script web apps don't handle.
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, data })
    });
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || 'Request failed');
    return json.data;
  }
};

// ---------- Helpers ----------

function money(n) {
  const num = Number(n) || 0;
  return '৳' + num.toLocaleString('en-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d) {
  if (!d) return '—';
  const date = new Date(d);
  if (isNaN(date.getTime())) return String(d);
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
}

function toast(msg, isError = false) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.style.background = isError ? 'var(--rust)' : 'var(--ink)';
  el.textContent = msg;
  toastRoot.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function stampFor(outstanding) {
  if (outstanding <= 0) return '<span class="stamp settled">Settled</span>';
  return '<span class="stamp due">Due</span>';
}

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

// ---------- Router ----------

const routes = {
  dashboard: renderDashboard,
  customers: renderCustomers,
  vendors: renderVendors,
  links: renderLinks
};

function setActiveNav(route) {
  document.querySelectorAll('#nav button').forEach(b => {
    b.classList.toggle('active', b.dataset.route === route);
  });
}

function go(route, param) {
  location.hash = param ? `${route}/${param}` : route;
}

async function router() {
  const hash = location.hash.replace('#', '') || 'dashboard';
  const [route, param] = hash.split('/');
  setActiveNav(route);
  main.innerHTML = '<div class="loading-note">Loading…</div>';

  if (!API_URL || API_URL.includes('PASTE_YOUR')) {
    main.innerHTML = `
      <div class="config-warning">
        <strong>Not connected yet.</strong> Open <code>web/config.js</code> and set
        <code>API_URL</code> to your deployed Apps Script web app URL. See the README for steps.
      </div>`;
    return;
  }

  try {
    if (route === 'customerDetail') await renderCustomerDetail(param);
    else if (route === 'vendorDetail') await renderVendorDetail(param);
    else if (routes[route]) await routes[route]();
    else await renderDashboard();
  } catch (err) {
    main.innerHTML = `<div class="config-warning"><strong>Something went wrong.</strong> ${err.message}</div>`;
  }
}

window.addEventListener('hashchange', router);
document.getElementById('nav').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-route]');
  if (btn) go(btn.dataset.route);
});

// ---------- Dashboard ----------

async function renderDashboard() {
  const d = await api.get('dashboard');
  main.innerHTML = `
    <div class="page-header">
      <div>
        <div class="eyebrow">Overview</div>
        <h2>Dashboard</h2>
      </div>
    </div>
    <div class="stat-row">
      <div class="stat-card receivable">
        <div class="label">Total Receivable</div>
        <div class="value">${money(d.totalReceivable)}</div>
      </div>
      <div class="stat-card payable">
        <div class="label">Total Payable</div>
        <div class="value">${money(d.totalPayable)}</div>
      </div>
      <div class="stat-card">
        <div class="label">Customers</div>
        <div class="value">${d.customerCount}</div>
      </div>
      <div class="stat-card">
        <div class="label">Vendors</div>
        <div class="value">${d.vendorCount}</div>
      </div>
      <div class="stat-card">
        <div class="label">Invoices Issued</div>
        <div class="value">${d.invoiceCount}</div>
      </div>
      <div class="stat-card">
        <div class="label">Vendor Bills</div>
        <div class="value">${d.vendorBillCount}</div>
      </div>
    </div>
    <div class="card">
      <div class="card-head"><h3>Where to go next</h3></div>
      <table><tbody>
        <tr><td>Add a customer, raise an invoice, and log payments as they come in.</td>
            <td style="text-align:right"><button class="btn small secondary" onclick="go('customers')">Customer Ledger →</button></td></tr>
        <tr><td>Track parts bought from vendors — either against an invoice or as loose workshop stock.</td>
            <td style="text-align:right"><button class="btn small secondary" onclick="go('vendors')">Vendor Ledger →</button></td></tr>
        <tr><td>Link a customer invoice to the vendor bill that supplied its parts, job by job.</td>
            <td style="text-align:right"><button class="btn small secondary" onclick="go('links')">Job Tracking →</button></td></tr>
      </tbody></table>
    </div>
  `;
}

// ---------- Customers ----------

async function renderCustomers() {
  const customers = await api.get('customers');
  main.innerHTML = `
    <div class="page-header">
      <div>
        <div class="eyebrow">Receivables</div>
        <h2>Customer Ledger</h2>
      </div>
      <button class="btn" id="add-customer-btn">+ Add Customer</button>
    </div>
    <div class="card">
      <table>
        <thead><tr>
          <th>Customer</th><th>Phone</th><th>Invoiced</th><th>Paid</th><th>Outstanding</th><th>Status</th>
        </tr></thead>
        <tbody>
          ${customers.length ? customers.map(c => `
            <tr class="clickable" onclick="go('customerDetail','${c.CustomerID}')">
              <td><strong>${c.Name}</strong><br><span class="mono" style="font-size:11px;color:var(--ink-soft)">${c.CustomerID}</span></td>
              <td>${c.Phone || '—'}</td>
              <td class="amount">${money(c.TotalInvoiced)}</td>
              <td class="amount paid">${money(c.TotalPaid)}</td>
              <td class="amount due">${money(c.Outstanding)}</td>
              <td>${stampFor(c.Outstanding)}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="6">No customers yet. Add your first one.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('add-customer-btn').onclick = () => openCustomerForm();
}

async function renderCustomerDetail(id) {
  const { customer, invoices, payments } = await api.get('customerDetail', { id });
  main.innerHTML = `
    <div class="breadcrumb"><a href="#customers">Customer Ledger</a> / ${customer.CustomerID}</div>
    <div class="page-header">
      <div>
        <h2>${customer.Name}</h2>
        <div class="detail-meta">
          <span>${customer.Phone || 'No phone on file'}</span>
          <span>${customer.Address || ''}</span>
        </div>
      </div>
      <div>${stampFor(customer.Outstanding)}</div>
    </div>
    <div class="stat-row">
      <div class="stat-card"><div class="label">Total Invoiced</div><div class="value">${money(customer.TotalInvoiced)}</div></div>
      <div class="stat-card"><div class="label">Total Paid</div><div class="value" style="color:var(--moss)">${money(customer.TotalPaid)}</div></div>
      <div class="stat-card receivable"><div class="label">Outstanding</div><div class="value">${money(customer.Outstanding)}</div></div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>Invoices</h3>
        <button class="btn small" id="add-invoice-btn">+ Add Invoice</button>
      </div>
      <table>
        <thead><tr><th>Invoice</th><th>Date</th><th>Description</th><th>Amount</th><th>Paid</th><th>Due</th></tr></thead>
        <tbody>
          ${invoices.length ? invoices.map(i => `
            <tr>
              <td class="mono">${i.InvoiceID}</td>
              <td>${fmtDate(i.Date)}</td>
              <td>${i.Description || '—'}</td>
              <td class="amount">${money(i.Amount)}</td>
              <td class="amount paid">${money(i.Paid)}</td>
              <td class="amount due">${money(i.Due)}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="6">No invoices yet.</td></tr>`}
        </tbody>
      </table>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>Payments</h3>
        <button class="btn small" id="add-payment-btn">+ Add Payment</button>
      </div>
      <table>
        <thead><tr><th>Payment</th><th>Date</th><th>Against Invoice</th><th>Method</th><th>Amount</th></tr></thead>
        <tbody>
          ${payments.length ? payments.map(p => `
            <tr>
              <td class="mono">${p.PaymentID}</td>
              <td>${fmtDate(p.Date)}</td>
              <td class="mono">${p.InvoiceID || 'On account'}</td>
              <td>${p.Method || '—'}</td>
              <td class="amount paid">${money(p.Amount)}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="5">No payments logged yet.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('add-invoice-btn').onclick = () => openInvoiceForm(customer, invoices);
  document.getElementById('add-payment-btn').onclick = () => openCustomerPaymentForm(customer, invoices);
}

// ---------- Vendors ----------

async function renderVendors() {
  const vendors = await api.get('vendors');
  main.innerHTML = `
    <div class="page-header">
      <div>
        <div class="eyebrow">Payables</div>
        <h2>Vendor Ledger</h2>
      </div>
      <button class="btn" id="add-vendor-btn">+ Add Vendor</button>
    </div>
    <div class="card">
      <table>
        <thead><tr>
          <th>Vendor</th><th>Phone</th><th>Billed</th><th>Paid</th><th>Payable</th><th>Status</th>
        </tr></thead>
        <tbody>
          ${vendors.length ? vendors.map(v => `
            <tr class="clickable" onclick="go('vendorDetail','${v.VendorID}')">
              <td><strong>${v.Name}</strong><br><span class="mono" style="font-size:11px;color:var(--ink-soft)">${v.VendorID}</span></td>
              <td>${v.Phone || '—'}</td>
              <td class="amount">${money(v.TotalBilled)}</td>
              <td class="amount paid">${money(v.TotalPaid)}</td>
              <td class="amount due">${money(v.Outstanding)}</td>
              <td>${stampFor(v.Outstanding)}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="6">No vendors yet. Add your first one.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('add-vendor-btn').onclick = () => openVendorForm();
}

async function renderVendorDetail(id) {
  const { vendor, bills, payments } = await api.get('vendorDetail', { id });
  main.innerHTML = `
    <div class="breadcrumb"><a href="#vendors">Vendor Ledger</a> / ${vendor.VendorID}</div>
    <div class="page-header">
      <div>
        <h2>${vendor.Name}</h2>
        <div class="detail-meta">
          <span>${vendor.Phone || 'No phone on file'}</span>
          <span>${vendor.Address || ''}</span>
        </div>
      </div>
      <div>${stampFor(vendor.Outstanding)}</div>
    </div>
    <div class="stat-row">
      <div class="stat-card"><div class="label">Total Billed</div><div class="value">${money(vendor.TotalBilled)}</div></div>
      <div class="stat-card"><div class="label">Total Paid</div><div class="value" style="color:var(--moss)">${money(vendor.TotalPaid)}</div></div>
      <div class="stat-card payable"><div class="label">Payable</div><div class="value">${money(vendor.Outstanding)}</div></div>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>Bills &amp; Stock</h3>
        <button class="btn small" id="add-bill-btn">+ Add Bill / Stock</button>
      </div>
      <table>
        <thead><tr><th>Bill</th><th>Date</th><th>Type</th><th>Ref No.</th><th>Description</th><th>Amount</th><th>Due</th></tr></thead>
        <tbody>
          ${bills.length ? bills.map(b => `
            <tr>
              <td class="mono">${b.BillID}</td>
              <td>${fmtDate(b.Date)}</td>
              <td>${b.Type}</td>
              <td class="mono">${b.RefNo || '—'}</td>
              <td>${b.Description || '—'}</td>
              <td class="amount">${money(b.Amount)}</td>
              <td class="amount due">${money(b.Due)}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="7">No bills recorded yet.</td></tr>`}
        </tbody>
      </table>
    </div>

    <div class="card">
      <div class="card-head">
        <h3>Payments</h3>
        <button class="btn small" id="add-vpayment-btn">+ Add Payment</button>
      </div>
      <table>
        <thead><tr><th>Payment</th><th>Date</th><th>Against Bill</th><th>Method</th><th>Amount</th></tr></thead>
        <tbody>
          ${payments.length ? payments.map(p => `
            <tr>
              <td class="mono">${p.PaymentID}</td>
              <td>${fmtDate(p.Date)}</td>
              <td class="mono">${p.BillID || 'On account'}</td>
              <td>${p.Method || '—'}</td>
              <td class="amount paid">${money(p.Amount)}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="5">No payments logged yet.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('add-bill-btn').onclick = () => openVendorBillForm(vendor);
  document.getElementById('add-vpayment-btn').onclick = () => openVendorPaymentForm(vendor, bills);
}

// ---------- Job tracking (Links) ----------

async function renderLinks() {
  const [links, customers, vendors] = await Promise.all([
    api.get('links'), api.get('customers'), api.get('vendors')
  ]);
  main.innerHTML = `
    <div class="page-header">
      <div>
        <div class="eyebrow">Job Costing</div>
        <h2>Invoice → Vendor Tracking</h2>
      </div>
      <button class="btn" id="add-link-btn">+ Link Invoice to Vendor Bill</button>
    </div>
    <div class="card">
      <table>
        <thead><tr><th>Customer Invoice</th><th>Vendor</th><th>Vendor Bill</th><th>Amount</th><th>Date</th><th>Notes</th></tr></thead>
        <tbody>
          ${links.length ? links.map(l => `
            <tr>
              <td class="mono">${l.CustomerInvoiceID}<br><span style="font-family:var(--font-body);font-size:12px;color:var(--ink-soft)">${l.CustomerName || ''}</span></td>
              <td>${l.VendorName || l.VendorID}</td>
              <td class="mono">${l.VendorBillID || '—'}</td>
              <td class="amount">${money(l.Amount)}</td>
              <td>${fmtDate(l.Date)}</td>
              <td>${l.Notes || '—'}</td>
            </tr>`).join('') : `<tr class="empty-row"><td colspan="6">No jobs linked yet.</td></tr>`}
        </tbody>
      </table>
    </div>
  `;
  document.getElementById('add-link-btn').onclick = () => openLinkForm(customers, vendors);
}

// ---------- Modals / forms ----------

function openModal(innerHtml) {
  modalRoot.innerHTML = `<div class="modal-backdrop" id="backdrop"><div class="modal">${innerHtml}</div></div>`;
  document.getElementById('backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'backdrop') closeModal();
  });
}

function closeModal() {
  modalRoot.innerHTML = '';
}

function formErrorBox(msg) {
  return msg ? `<div class="form-error">${msg}</div>` : '';
}

async function handleSubmit(formEl, action, buildData, onDone) {
  const errorHolder = formEl.querySelector('.form-error-slot');
  try {
    const data = buildData();
    await api.post(action, data);
    closeModal();
    toast('Saved.');
    if (onDone) await onDone();
  } catch (err) {
    if (errorHolder) errorHolder.innerHTML = formErrorBox(err.message);
  }
}

function openCustomerForm() {
  openModal(`
    <h3>Add Customer</h3>
    <div class="modal-sub">New entry in the Customers tab.</div>
    <form id="f">
      <div class="field"><label>Name</label><input name="Name" required /></div>
      <div class="field"><label>Phone</label><input name="Phone" /></div>
      <div class="field"><label>Address</label><input name="Address" /></div>
      <div class="field"><label>Notes</label><textarea name="Notes" rows="2"></textarea></div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Add Customer</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    handleSubmit(e.target, 'addCustomer', () => Object.fromEntries(fd), renderCustomers);
  });
}

function openVendorForm() {
  openModal(`
    <h3>Add Vendor</h3>
    <div class="modal-sub">New entry in the Vendors tab.</div>
    <form id="f">
      <div class="field"><label>Name</label><input name="Name" required /></div>
      <div class="field"><label>Phone</label><input name="Phone" /></div>
      <div class="field"><label>Address</label><input name="Address" /></div>
      <div class="field"><label>Notes</label><textarea name="Notes" rows="2"></textarea></div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Add Vendor</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    handleSubmit(e.target, 'addVendor', () => Object.fromEntries(fd), renderVendors);
  });
}

function openInvoiceForm(customer) {
  openModal(`
    <h3>Add Invoice</h3>
    <div class="modal-sub">For ${customer.Name} (${customer.CustomerID})</div>
    <form id="f">
      <div class="field"><label>Date</label><input type="date" name="Date" value="${todayIso()}" required /></div>
      <div class="field"><label>Description</label><input name="Description" placeholder="e.g. Engine service + parts" /></div>
      <div class="field"><label>Amount (৳)</label><input type="number" name="Amount" min="0" step="0.01" required /></div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Add Invoice</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    fd.CustomerID = customer.CustomerID;
    handleSubmit(e.target, 'addInvoice', () => fd, () => renderCustomerDetail(customer.CustomerID));
  });
}

function openCustomerPaymentForm(customer, invoices) {
  const options = invoices.map(i => `<option value="${i.InvoiceID}">${i.InvoiceID} — Due ${money(i.Due)}</option>`).join('');
  openModal(`
    <h3>Add Payment</h3>
    <div class="modal-sub">From ${customer.Name} (${customer.CustomerID})</div>
    <form id="f">
      <div class="field">
        <label>Against Invoice (optional)</label>
        <select name="InvoiceID"><option value="">On account (no specific invoice)</option>${options}</select>
      </div>
      <div class="field"><label>Date</label><input type="date" name="Date" value="${todayIso()}" required /></div>
      <div class="field"><label>Amount (৳)</label><input type="number" name="Amount" min="0" step="0.01" required /></div>
      <div class="field"><label>Method</label><input name="Method" placeholder="Cash / bKash / Bank" /></div>
      <div class="field"><label>Notes</label><input name="Notes" /></div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Add Payment</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    fd.CustomerID = customer.CustomerID;
    handleSubmit(e.target, 'addCustomerPayment', () => fd, () => renderCustomerDetail(customer.CustomerID));
  });
}

function openVendorBillForm(vendor) {
  openModal(`
    <h3>Add Vendor Bill</h3>
    <div class="modal-sub">For ${vendor.Name} (${vendor.VendorID})</div>
    <form id="f">
      <div class="field"><label>Type</label>
        <select name="Type"><option value="Invoice">Invoice</option><option value="Stock">Workshop stock (no invoice)</option></select>
      </div>
      <div class="field"><label>Date</label><input type="date" name="Date" value="${todayIso()}" required /></div>
      <div class="field"><label>Reference No. (optional)</label><input name="RefNo" placeholder="Vendor's invoice/receipt no." /></div>
      <div class="field"><label>Description</label><input name="Description" placeholder="e.g. Brake pads, filters" /></div>
      <div class="field"><label>Amount (৳)</label><input type="number" name="Amount" min="0" step="0.01" required /></div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Add Bill</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    fd.VendorID = vendor.VendorID;
    handleSubmit(e.target, 'addVendorBill', () => fd, () => renderVendorDetail(vendor.VendorID));
  });
}

function openVendorPaymentForm(vendor, bills) {
  const options = bills.map(b => `<option value="${b.BillID}">${b.BillID} — Due ${money(b.Due)}</option>`).join('');
  openModal(`
    <h3>Add Vendor Payment</h3>
    <div class="modal-sub">To ${vendor.Name} (${vendor.VendorID})</div>
    <form id="f">
      <div class="field">
        <label>Against Bill (optional)</label>
        <select name="BillID"><option value="">On account (no specific bill)</option>${options}</select>
      </div>
      <div class="field"><label>Date</label><input type="date" name="Date" value="${todayIso()}" required /></div>
      <div class="field"><label>Amount (৳)</label><input type="number" name="Amount" min="0" step="0.01" required /></div>
      <div class="field"><label>Method</label><input name="Method" placeholder="Cash / bKash / Bank" /></div>
      <div class="field"><label>Notes</label><input name="Notes" /></div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Add Payment</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    fd.VendorID = vendor.VendorID;
    handleSubmit(e.target, 'addVendorPayment', () => fd, () => renderVendorDetail(vendor.VendorID));
  });
}

function openLinkForm(customers, vendors) {
  const vendorOptions = vendors.map(v => `<option value="${v.VendorID}">${v.Name}</option>`).join('');
  openModal(`
    <h3>Link Invoice → Vendor Bill</h3>
    <div class="modal-sub">Record which vendor supplied parts for a customer job.</div>
    <form id="f">
      <div class="field"><label>Customer Invoice ID</label>
        <input name="CustomerInvoiceID" placeholder="e.g. INV-1025" required />
      </div>
      <div class="field"><label class="mono" style="font-weight:400;text-transform:none;letter-spacing:0">Tip: find the invoice ID on the customer's detail page.</label></div>
      <div class="field"><label>Vendor</label>
        <select name="VendorID" required><option value="">Select vendor…</option>${vendorOptions}</select>
      </div>
      <div class="field"><label>Vendor Bill ID (optional)</label><input name="VendorBillID" placeholder="e.g. VB-450" /></div>
      <div class="field"><label>Amount (৳)</label><input type="number" name="Amount" min="0" step="0.01" required /></div>
      <div class="field"><label>Date</label><input type="date" name="Date" value="${todayIso()}" required /></div>
      <div class="field"><label>Notes</label><input name="Notes" /></div>
      <div class="field check">
        <input type="checkbox" name="AlsoRecordPayment" id="also-pay" />
        <label for="also-pay">Also record this as a real vendor payment (affects payable balance)</label>
      </div>
      <div class="form-error-slot"></div>
      <div class="modal-actions">
        <button type="button" class="btn secondary" onclick="closeModal()">Cancel</button>
        <button type="submit" class="btn">Save Link</button>
      </div>
    </form>
  `);
  document.getElementById('f').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    fd.AlsoRecordPayment = e.target.querySelector('#also-pay').checked;
    handleSubmit(e.target, 'addLink', () => fd, renderLinks);
  });
}

// ---------- Boot ----------

router();
