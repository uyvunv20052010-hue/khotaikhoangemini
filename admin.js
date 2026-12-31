(() => {
  const cfg = window.KTK_CONFIG;
  let adminToken = sessionStorage.getItem("ktk_admin_token") || "";
  let currentTab = "overview";
  let ordersCache = [];
  let revealSecrets = false;

  const STATUS_LABELS = {
    pending_payment: "Chờ chuyển khoản",
    paid: "Đã thanh toán",
    processing: "Đang nâng cấp",
    completed: "Hoàn thành",
    cancelled: "Đã hủy",
    refunded: "Đã hoàn tiền",
    pending: "Chờ xác nhận",
    confirmed: "Đã nhận tiền",
  };

  function vnd(n) {
    return `${Number(n || 0).toLocaleString("vi-VN")}₫`;
  }
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function fmtTime(iso) {
    if (!iso) return "—";
    return new Date(iso).toLocaleString("vi-VN");
  }
  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(window.__admToast);
    window.__admToast = setTimeout(() => el.classList.add("hidden"), 2500);
  }

  async function adminApi(body) {
    const headers = { "Content-Type": "application/json" };
    if (adminToken) headers["x-admin-token"] = adminToken;
    const res = await fetch(cfg.ADMIN_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (res.status === 401 && body.action !== "login") {
      adminToken = "";
      sessionStorage.removeItem("ktk_admin_token");
      showLogin();
      throw new Error(data.error || "Phiên đăng nhập đã hết hạn.");
    }
    if (!res.ok) throw new Error(data.error || "Có lỗi xảy ra.");
    return data;
  }

  function showLogin() {
    document.getElementById("loginView").classList.remove("hidden");
    document.getElementById("dashboardView").classList.add("hidden");
  }

  function showDashboard(admin) {
    document.getElementById("loginView").classList.add("hidden");
    document.getElementById("dashboardView").classList.remove("hidden");
    document.getElementById("adminWho").textContent = `· ${admin.display_name} (${admin.username})`;
    window.switchTab(currentTab);
  }

  window.handleAdminLogin = async (e) => {
    e.preventDefault();
    const errEl = document.getElementById("loginError");
    const btn = document.getElementById("loginBtn");
    errEl.textContent = "";
    btn.disabled = true;
    btn.textContent = "Đang xác thực...";
    try {
      const res = await adminApi({
        action: "login",
        username: document.getElementById("adminUser").value.trim(),
        password: document.getElementById("adminPass").value,
      });
      adminToken = res.token;
      sessionStorage.setItem("ktk_admin_token", adminToken);
      showDashboard(res.admin);
      toast("Đăng nhập Admin thành công");
    } catch (err) {
      errEl.textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = "Đăng nhập quản trị";
    }
  };

  window.handleAdminLogout = async () => {
    try { await adminApi({ action: "logout" }); } catch (_) {}
    adminToken = "";
    sessionStorage.removeItem("ktk_admin_token");
    showLogin();
  };

  window.switchTab = async (tab) => {
    currentTab = tab;
    document.querySelectorAll("[data-tab]").forEach((b) => {
      const active = b.dataset.tab === tab;
      b.classList.toggle("btn-primary", active);
      b.classList.toggle("btn-outline", !active);
    });
    const container = document.getElementById("tabContent");
    container.innerHTML = `<div class="panel" style="color:#64748b">Đang tải dữ liệu...</div>`;
    try {
      if (tab === "overview") await renderOverview(container);
      else if (tab === "orders") await renderOrders(container);
      else if (tab === "customers") await renderCustomers(container);
      else if (tab === "payments") await renderPayments(container);
      else if (tab === "secrets") await renderSecrets(container);
    } catch (err) {
      container.innerHTML = `<div class="panel" style="color:#dc2626">${esc(err.message)}</div>`;
    }
  };

  async function renderOverview(el) {
    const { stats } = await adminApi({ action: "dashboard_stats" });
    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-lbl">Tổng doanh thu (đã thu)</div>
          <div class="kpi-val num" style="color:#1e5eff">${vnd(stats.total_revenue)}</div>
          <div class="kpi-sub">Chờ thanh toán: ${vnd(stats.pending_revenue)}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Tổng giá vốn (giá nhập)</div>
          <div class="kpi-val num" style="color:#475569">${vnd(stats.total_cost)}</div>
          <div class="kpi-sub">Dữ liệu ẩn trong ktk_product_secrets</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Lợi nhuận ròng (Lời / Lỗ)</div>
          <div class="kpi-val num" style="color:${stats.total_profit >= 0 ? "#059669" : "#dc2626"}">${vnd(stats.total_profit)}</div>
          <div class="kpi-sub">Biên lợi nhuận: <strong>${stats.profit_margin}%</strong></div>
        </div>
        <div class="kpi-card">
          <div class="kpi-lbl">Đơn hàng &amp; Khách hàng</div>
          <div class="kpi-val num">${stats.total_orders} đơn</div>
          <div class="kpi-sub">${stats.total_customers} khách · Hoàn tiền: ${vnd(stats.refunded_amount)}</div>
        </div>
      </div>

      <div class="panel">
        <h3 style="margin:0 0 12px;font-size:16px">Phân tích doanh thu &amp; lời lỗ theo sản phẩm</h3>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Sản phẩm</th><th>Số lượng</th><th>Doanh thu</th><th>Giá vốn</th><th>Lợi nhuận</th></tr>
            </thead>
            <tbody>
              ${stats.by_product.length ? stats.by_product.map((p) => `
                <tr>
                  <td><strong>${esc(p.product_name)}</strong></td>
                  <td class="num">${p.quantity}</td>
                  <td class="num">${vnd(p.revenue)}</td>
                  <td class="num">${vnd(p.cost)}</td>
                  <td class="num" style="color:${p.profit >= 0 ? "#059669" : "#dc2626"};font-weight:700">${vnd(p.profit)}</td>
                </tr>`).join("") : `<tr><td colspan="5" style="color:#64748b">Chưa có đơn hàng nào được thanh toán.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  async function renderOrders(el, statusFilter = "all") {
    const { orders } = await adminApi({ action: "list_orders", status: statusFilter });
    ordersCache = orders;
    el.innerHTML = `
      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap">
          <h3 style="margin:0;font-size:16px">Danh sách đơn hàng (${orders.length})</h3>
          <select class="select" style="width:auto" id="ordFilterSel">
            <option value="all" ${statusFilter === "all" ? "selected" : ""}>Tất cả trạng thái</option>
            <option value="pending_payment" ${statusFilter === "pending_payment" ? "selected" : ""}>Chờ chuyển khoản</option>
            <option value="paid" ${statusFilter === "paid" ? "selected" : ""}>Đã thanh toán</option>
            <option value="processing" ${statusFilter === "processing" ? "selected" : ""}>Đang nâng cấp</option>
            <option value="completed" ${statusFilter === "completed" ? "selected" : ""}>Hoàn thành</option>
            <option value="cancelled" ${statusFilter === "cancelled" ? "selected" : ""}>Đã hủy</option>
            <option value="refunded" ${statusFilter === "refunded" ? "selected" : ""}>Đã hoàn tiền</option>
          </select>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Mã đơn</th><th>Khách / Email nâng cấp</th><th>Sản phẩm</th><th>Thu</th><th>Lời</th><th>Trạng thái</th><th>Thời gian</th><th></th></tr>
            </thead>
            <tbody>
              ${orders.length ? orders.map((o) => `
                <tr>
                  <td><strong>${esc(o.order_code)}</strong></td>
                  <td>
                    <div>${esc(o.customer_name || "Khách")} · ${esc(o.customer_email)}</div>
                    ${o.upgrade_email ? `<div style="font-size:12px;color:#1e5eff">Nâng cấp: ${esc(o.upgrade_email)}</div>` : `<div style="font-size:12px;color:#64748b">Cấp TK mới</div>`}
                  </td>
                  <td>${esc(o.product_name)} <span style="color:#64748b">×${o.quantity}</span></td>
                  <td class="num"><strong>${vnd(o.total_amount)}</strong></td>
                  <td class="num" style="color:${o.profit_amount >= 0 ? "#059669" : "#dc2626"};font-weight:700">${vnd(o.profit_amount)}</td>
                  <td><span class="status-pill st-${esc(o.status)}">${esc(STATUS_LABELS[o.status] || o.status)}</span></td>
                  <td style="font-size:12.5px;color:#64748b">${fmtTime(o.created_at)}</td>
                  <td><button class="btn btn-sm btn-outline" onclick="openOrderEdit('${o.id}')">Xử lý</button></td>
                </tr>`).join("") : `<tr><td colspan="8" style="color:#64748b">Chưa có đơn hàng nào.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
    document.getElementById("ordFilterSel").onchange = (e) => renderOrders(el, e.target.value);
  }

  window.openOrderEdit = (id) => {
    const o = ordersCache.find((x) => x.id === id);
    if (!o) return;
    document.getElementById("oemTitle").textContent = `Đơn ${o.order_code}`;
    document.getElementById("oemBody").innerHTML = `
      <form onsubmit="saveOrderEdit(event, '${o.id}')">
        <div style="font-size:13px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:12px">
          <div><strong>Sản phẩm:</strong> ${esc(o.product_name)} (×${o.quantity})</div>
          <div><strong>Email khách:</strong> ${esc(o.customer_email)}</div>
          ${o.upgrade_email ? `<div><strong>Email nâng cấp:</strong> ${esc(o.upgrade_email)}</div>` : ""}
          <div><strong>Doanh thu / Vốn / Lời:</strong> ${vnd(o.total_amount)} / ${vnd(o.total_cost)} / <span style="color:#059669;font-weight:700">${vnd(o.profit_amount)}</span></div>
          ${o.note ? `<div><strong>Ghi chú khách:</strong> ${esc(o.note)}</div>` : ""}
        </div>
        <div class="field">
          <label>Trạng thái đơn</label>
          <select class="select" id="oemStatus">
            ${["pending_payment", "paid", "processing", "completed", "cancelled", "refunded"].map((s) =>
              `<option value="${s}" ${o.status === s ? "selected" : ""}>${STATUS_LABELS[s]}</option>`
            ).join("")}
          </select>
        </div>
        <div class="field">
          <label>Thông tin bàn giao / ghi chú cho khách (hiện khi khách tra cứu)</label>
          <textarea class="textarea" id="oemDelivered" placeholder="VD: Đã kích hoạt thành công trên email...">${esc(o.delivered_info || "")}</textarea>
        </div>
        <button class="btn btn-emerald" style="width:100%" type="submit">Lưu cập nhật</button>
      </form>
    `;
    document.getElementById("orderEditModal").classList.remove("hidden");
  };

  window.saveOrderEdit = async (e, id) => {
    e.preventDefault();
    try {
      await adminApi({
        action: "update_order_status",
        order_id: id,
        status: document.getElementById("oemStatus").value,
        delivered_info: document.getElementById("oemDelivered").value.trim(),
      });
      document.getElementById("orderEditModal").classList.add("hidden");
      toast("Đã cập nhật đơn hàng");
      renderOrders(document.getElementById("tabContent"));
    } catch (err) {
      toast(err.message);
    }
  };

  async function renderCustomers(el) {
    const { customers } = await adminApi({ action: "list_customers" });
    el.innerHTML = `
      <div class="panel">
        <h3 style="margin:0 0 12px;font-size:16px">Đơn hàng theo từng khách (${customers.length})</h3>
        <div style="display:grid;gap:12px">
          ${customers.length ? customers.map((c) => `
            <details style="border:1px solid #e5e7eb;border-radius:12px;padding:12px;background:#fff">
              <summary style="cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
                <span><strong>${esc(c.full_name || "Khách hàng")}</strong> · <span style="color:#64748b">${esc(c.email)}</span> ${c.phone ? `· ${esc(c.phone)}` : ""}</span>
                <span style="font-size:13px">
                  <strong>${c.order_count}</strong> đơn · Thu <strong class="num" style="color:#1e5eff">${vnd(c.computed_spent)}</strong> · Lời <strong class="num" style="color:#059669">${vnd(c.computed_profit)}</strong>
                </span>
              </summary>
              <div class="table-wrap" style="margin-top:10px">
                <table class="table">
                  <thead><tr><th>Mã đơn</th><th>Sản phẩm</th><th>SL</th><th>Tổng tiền</th><th>Lời</th><th>Trạng thái</th></tr></thead>
                  <tbody>
                    ${(c.orders || []).map((o) => `
                      <tr>
                        <td><strong>${esc(o.order_code)}</strong></td>
                        <td>${esc(o.product_name)}</td>
                        <td>${o.quantity}</td>
                        <td class="num">${vnd(o.total_amount)}</td>
                        <td class="num" style="color:#059669">${vnd(o.profit_amount)}</td>
                        <td><span class="status-pill st-${esc(o.status)}">${esc(STATUS_LABELS[o.status] || o.status)}</span></td>
                      </tr>`).join("")}
                  </tbody>
                </table>
              </div>
            </details>`).join("") : `<div style="color:#64748b">Chưa có khách hàng nào đặt đơn.</div>`}
        </div>
      </div>
    `;
  }

  async function renderPayments(el) {
    const { payments } = await adminApi({ action: "list_payments" });
    el.innerHTML = `
      <div class="panel">
        <h3 style="margin:0 0 12px;font-size:16px">Lịch sử chuyển khoản TPBank (${payments.length})</h3>
        <div class="table-wrap">
          <table class="table">
            <thead>
              <tr><th>Mã đơn</th><th>Nội dung CK</th><th>Số tiền</th><th>Tài khoản nhận</th><th>Trạng thái</th><th>Thời gian</th><th></th></tr>
            </thead>
            <tbody>
              ${payments.length ? payments.map((p) => `
                <tr>
                  <td><strong>${esc(p.order_code)}</strong></td>
                  <td>${esc(p.transfer_content)}</td>
                  <td class="num"><strong>${vnd(p.amount)}</strong></td>
                  <td>${esc(p.bank_name)} · ${esc(p.account_number)}</td>
                  <td><span class="status-pill st-${esc(p.status)}">${esc(STATUS_LABELS[p.status] || p.status)}</span></td>
                  <td style="font-size:12.5px;color:#64748b">${fmtTime(p.paid_at || p.created_at)}</td>
                  <td>${p.status === "pending"
                    ? `<button class="btn btn-sm btn-emerald" onclick="confirmPayment('${p.id}')">Xác nhận đã nhận</button>`
                    : `<span style="font-size:12px;color:#64748b">${esc(p.confirmed_by || "")}</span>`}</td>
                </tr>`).join("") : `<tr><td colspan="7" style="color:#64748b">Chưa có lịch sử chuyển khoản.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  window.confirmPayment = async (paymentId) => {
    const ref = prompt("Mã tham chiếu ngân hàng (không bắt buộc):") || "";
    try {
      await adminApi({ action: "confirm_payment", payment_id: paymentId, reference_code: ref });
      toast("Đã xác nhận chuyển khoản!");
      renderPayments(document.getElementById("tabContent"));
    } catch (err) {
      toast(err.message);
    }
  };

  async function renderSecrets(el) {
    const [{ products }, { secrets }] = await Promise.all([
      adminApi({ action: "list_products_admin" }),
      adminApi({ action: "list_secrets", reveal: revealSecrets }),
    ]);

    el.innerHTML = `
      <div class="panel">
        <h3 style="margin:0 0 12px;font-size:16px">Giá nhập &amp; Giá bán (Giá nhập bị ẩn hoàn toàn khỏi web khách)</h3>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Sản phẩm</th><th>Giá nhập (Ẩn)</th><th>Giá bán</th><th>Giá gốc gạch</th><th>Lời / đơn</th><th></th></tr></thead>
            <tbody>
              ${products.map((p) => {
                const sec = Array.isArray(p.ktk_product_secrets) ? p.ktk_product_secrets[0] : p.ktk_product_secrets;
                const cost = Number(sec?.cost_price ?? 0);
                const profit = Number(p.sale_price) - cost;
                return `
                  <tr>
                    <td><strong>${esc(p.short_name)}</strong></td>
                    <td><input class="input" style="width:120px;padding:6px 8px" type="number" id="cost_${p.id}" value="${cost}" /></td>
                    <td><input class="input" style="width:120px;padding:6px 8px" type="number" id="sale_${p.id}" value="${p.sale_price}" /></td>
                    <td><input class="input" style="width:120px;padding:6px 8px" type="number" id="orig_${p.id}" value="${p.original_price}" /></td>
                    <td class="num" style="color:${profit >= 0 ? "#059669" : "#dc2626"};font-weight:700">${vnd(profit)}</td>
                    <td><button class="btn btn-sm btn-primary" onclick="savePricing('${p.id}')">Lưu</button></td>
                  </tr>`;
              }).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="panel">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
          <div>
            <h3 style="margin:0;font-size:16px">Kho Key bảo mật (ktk_app_secrets)</h3>
            <div style="font-size:12.5px;color:#64748b">Các key nhạy cảm chỉ lưu trong Supabase Postgres &amp; khóa RLS hoàn toàn.</div>
          </div>
          <button class="btn btn-sm btn-outline" onclick="toggleRevealSecrets()">${revealSecrets ? "🙈 Ẩn giá trị" : "👁 Hiện giá trị"}</button>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Key Name</th><th>Giá trị</th><th>Mô tả</th><th></th></tr></thead>
            <tbody>
              ${secrets.map((s) => `
                <tr>
                  <td><strong class="secret-val">${esc(s.key_name)}</strong></td>
                  <td class="secret-val">${esc(s.key_value)}</td>
                  <td style="color:#64748b">${esc(s.description || "")}</td>
                  <td><button class="btn btn-sm btn-outline" onclick="deleteSecret('${esc(s.key_name)}')">Xóa</button></td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
        <form onsubmit="addSecret(event)" style="display:grid;grid-template-columns:1fr 1fr 1fr auto;gap:8px;margin-top:14px;align-items:end">
          <div><label style="font-size:12px;font-weight:600">Tên Key</label><input class="input" id="secName" placeholder="VD: SUPPLIER_API_KEY" required /></div>
          <div><label style="font-size:12px;font-weight:600">Giá trị</label><input class="input" id="secVal" placeholder="Nhập key bí mật" required /></div>
          <div><label style="font-size:12px;font-weight:600">Mô tả</label><input class="input" id="secDesc" placeholder="Mục đích sử dụng" /></div>
          <button class="btn btn-emerald" type="submit">Lưu Key</button>
        </form>
      </div>
    `;
  }

  window.savePricing = async (id) => {
    try {
      await adminApi({
        action: "update_product_pricing",
        product_id: id,
        cost_price: Number(document.getElementById(`cost_${id}`).value),
        sale_price: Number(document.getElementById(`sale_${id}`).value),
        original_price: Number(document.getElementById(`orig_${id}`).value),
      });
      toast("Đã lưu bảng giá & giá nhập ẩn");
      renderSecrets(document.getElementById("tabContent"));
    } catch (err) {
      toast(err.message);
    }
  };

  window.toggleRevealSecrets = () => {
    revealSecrets = !revealSecrets;
    renderSecrets(document.getElementById("tabContent"));
  };

  window.addSecret = async (e) => {
    e.preventDefault();
    try {
      await adminApi({
        action: "upsert_secret",
        key_name: document.getElementById("secName").value.trim(),
        key_value: document.getElementById("secVal").value,
        description: document.getElementById("secDesc").value.trim(),
        is_masked: true,
      });
      toast("Đã lưu key bảo mật vào database");
      renderSecrets(document.getElementById("tabContent"));
    } catch (err) {
      toast(err.message);
    }
  };

  window.deleteSecret = async (keyName) => {
    if (!confirm(`Xóa key ${keyName}?`)) return;
    try {
      await adminApi({ action: "delete_secret", key_name: keyName });
      toast("Đã xóa key");
      renderSecrets(document.getElementById("tabContent"));
    } catch (err) {
      toast(err.message);
    }
  };

  async function init() {
    if (!adminToken) return showLogin();
    try {
      const { admin } = await adminApi({ action: "me" });
      showDashboard(admin);
    } catch (_) {
      showLogin();
    }
  }

  init();
})();
