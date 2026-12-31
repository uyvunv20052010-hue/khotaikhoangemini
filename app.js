(() => {
  const cfg = window.KTK_CONFIG;
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY);

  let products = [];
  let currentFilter = "all";
  let currentSearch = "";
  let cart = JSON.parse(localStorage.getItem("ktk_cart") || "[]");
  let activeProduct = null;
  let activeUpgradeMode = "upgrade_existing";
  let activeQty = 1;
  let activeCoupon = null;
  let currentSession = null;

  const STATUS_LABELS = {
    pending_payment: "Chờ chuyển khoản",
    paid: "Đã thanh toán",
    processing: "Đang nâng cấp",
    completed: "Hoàn thành",
    cancelled: "Đã hủy",
    refunded: "Đã hoàn tiền",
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

  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(window.__ktkToastTimer);
    window.__ktkToastTimer = setTimeout(() => el.classList.add("hidden"), 2600);
  }

  async function storeApi(body) {
    const headers = { "Content-Type": "application/json" };
    if (currentSession?.access_token) {
      headers.Authorization = `Bearer ${currentSession.access_token}`;
    }
    const res = await fetch(cfg.STORE_API_URL, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Có lỗi xảy ra.");
    return data;
  }

  function saveCart() {
    localStorage.setItem("ktk_cart", JSON.stringify(cart));
    const count = cart.reduce((s, item) => s + item.quantity, 0);
    document.getElementById("cartCount").textContent = count;
  }

  window.scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth" });
  };

  window.closeModal = (id) => document.getElementById(id).classList.add("hidden");
  window.backdropClose = (e, id) => {
    if (e.target.id === id) window.closeModal(id);
  };

  window.copyText = (txt, label = "Đã sao chép") => {
    navigator.clipboard?.writeText(txt).then(() => toast(`${label}: ${txt}`)).catch(() => toast(txt));
  };

  async function loadProducts() {
    const { data, error } = await sb
      .from("ktk_products")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (error) {
      document.getElementById("productGrid").innerHTML =
        `<div style="color:#dc2626;padding:20px">Không tải được sản phẩm: ${esc(error.message)}</div>`;
      return;
    }
    products = data || [];
    renderProducts();
  }

  function calcDiscount(p) {
    if (p.badge_text) return p.badge_text;
    if (p.original_price > p.sale_price) {
      return `-${Math.round(((p.original_price - p.sale_price) / p.original_price) * 100)}%`;
    }
    return "";
  }

  function renderProducts() {
    const grid = document.getElementById("productGrid");
    const list = products.filter((p) => {
      const hay = `${p.name} ${p.short_name} ${p.slug} ${p.summary || ""}`.toLowerCase();
      const matchFilter =
        currentFilter === "all" ||
        (currentFilter === "pro" && hay.includes("pro")) ||
        (currentFilter === "plus" && hay.includes("plus"));
      const matchSearch = !currentSearch || hay.includes(currentSearch.toLowerCase());
      return matchFilter && matchSearch;
    });

    if (list.length === 0) {
      grid.innerHTML = `<div style="padding:28px;background:#fff;border-radius:14px;border:1px solid #e5e7eb;color:#64748b">Không tìm thấy sản phẩm phù hợp.</div>`;
      return;
    }

    grid.innerHTML = list
      .map((p) => {
        const isPro = p.slug.includes("pro");
        const disc = calcDiscount(p);
        return `
        <article class="order-card" onclick="openProductById('${p.id}')">
          <div class="order-thumb ${isPro ? "theme-pro" : "theme-plus"}">
            ${disc ? `<span class="discount-badge">${esc(disc)}</span>` : ""}
            <div class="thumb-header">${isPro ? "Google Gemini + VEO 3" : "Google Gemini Plus"}</div>
            <div class="thumb-chips">
              <span class="thumb-chip">✦ Gemini ${isPro ? "Pro" : "Plus"}</span>
              <span class="thumb-chip">${isPro ? "VEO 3" : "Chính chủ"}</span>
              <span class="thumb-chip">12 Tháng</span>
            </div>
            <div style="text-align:center;font-size:11px;opacity:.72">${esc(p.warranty_label)}</div>
            <span class="thumb-offer-seal">LIMITED<br/>ORDER<br/>OFFER</span>
          </div>

          <div class="order-card-body">
            <h3 class="order-card-title">${esc(p.name)}</h3>
            <div class="order-price-sale num">${vnd(p.sale_price)}</div>
            <div class="order-price-orig num">${vnd(p.original_price)}</div>
            <div class="order-card-meta">
              <span class="meta-left">
                <span class="star-txt">★ ${esc(p.rating)}</span>
                <span>•</span>
                <span>Đã bán ${esc(p.sold_count)}</span>
              </span>
              <span class="order-pill-tag">🛒 Order</span>
            </div>
          </div>
        </article>`;
      })
      .join("");
  }

  window.setFilter = (filter, btn) => {
    currentFilter = filter;
    document.querySelectorAll("[data-filter]").forEach((b) => {
      b.classList.toggle("btn-primary", b === btn);
      b.classList.toggle("btn-outline", b !== btn);
    });
    renderProducts();
  };

  window.filterByKeyword = (kw) => {
    const btn = document.querySelector(`[data-filter="${kw}"]`);
    window.setFilter(kw, btn);
    window.scrollToSection("products");
  };

  document.getElementById("searchInput").addEventListener("input", (e) => {
    currentSearch = e.target.value.trim();
    renderProducts();
  });

  window.openProductBySlug = (slug) => {
    const p = products.find((x) => x.slug === slug);
    if (p) window.openProductById(p.id);
  };

  window.openProductById = async (id) => {
    const p = products.find((x) => x.id === id);
    if (!p) return;
    activeProduct = p;
    activeQty = 1;
    activeUpgradeMode = "upgrade_existing";
    activeCoupon = null;

    document.getElementById("pmTitle").textContent = p.short_name;
    document.getElementById("pmBody").innerHTML = `<div style="padding:20px;color:#64748b">Đang tải thông tin gói...</div>`;
    document.getElementById("productModal").classList.remove("hidden");

    const { data: reviews } = await sb
      .from("ktk_reviews")
      .select("*")
      .eq("product_id", p.id)
      .eq("is_visible", true)
      .order("created_at", { ascending: false });

    renderProductModal(p, reviews || []);
  };

  function renderProductModal(p, reviews) {
    const features = Array.isArray(p.features) ? p.features : [];
    const notes = Array.isArray(p.notes) ? p.notes : [];
    const faq = Array.isArray(p.faq) ? p.faq : [];
    const isPro = p.slug.includes("pro");
    const prefillEmail = currentSession?.user?.email || "";

    document.getElementById("pmBody").innerHTML = `
      <div class="detail-grid">
        <div>
          <div class="order-thumb ${isPro ? "theme-pro" : "theme-plus"}" style="margin-bottom:14px">
            <span class="discount-badge">${esc(calcDiscount(p))}</span>
            <div class="thumb-header">${isPro ? "Google Gemini + VEO 3" : "Google Gemini Plus"}</div>
            <div class="thumb-chips">
              <span class="thumb-chip">✦ ${esc(p.account_type)}</span>
              <span class="thumb-chip">🛒 Order</span>
              <span class="thumb-chip">${esc(p.duration_label)}</span>
            </div>
            <div style="text-align:center;font-size:11px;opacity:.75">${esc(p.warranty_label)}</div>
          </div>

          <h3 style="margin:0 0 6px;font-size:18px">${esc(p.name)}</h3>
          <div style="font-size:13px;color:#64748b;margin-bottom:12px">
            <span class="star-txt">★ ${esc(p.rating)}</span> (${esc(p.review_count)} đánh giá) · Đã bán <strong>${esc(p.sold_count)}</strong> · <span class="order-pill-tag">🛒 Order</span>
          </div>
          <p style="font-size:14px;color:#334155;margin:0 0 14px">${esc(p.summary)}</p>

          <h4 style="margin:14px 0 8px;font-size:14.5px">Tính năng nổi bật</h4>
          <ul class="feature-list">
            ${features.map((f) => `<li>${esc(f)}</li>`).join("")}
          </ul>

          <div class="info-box" style="margin-top:16px">
            <strong style="display:block;margin-bottom:6px">⚠ Lưu ý khi đặt Order</strong>
            <ul style="margin:0;padding-left:18px;display:grid;gap:4px">
              ${notes.map((n) => `<li>${esc(n)}</li>`).join("")}
            </ul>
          </div>

          ${faq.length ? `
          <h4 style="margin:18px 0 8px;font-size:14.5px">Câu hỏi thường gặp</h4>
          <div style="display:grid;gap:8px">
            ${faq.map((item) => `
              <details style="border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px;background:#f8fafc">
                <summary style="font-weight:600;font-size:13.5px;cursor:pointer">${esc(item.q)}</summary>
                <p style="margin:6px 0 0;font-size:13px;color:#475569">${esc(item.a)}</p>
              </details>`).join("")}
          </div>` : ""}
        </div>

        <div>
          <form id="orderForm" onsubmit="submitOrder(event)" style="border:1px solid #e5e7eb;border-radius:14px;padding:16px;background:#fff">
            <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:14px">
              <span class="order-price-sale num" style="font-size:24px">${vnd(p.sale_price)}</span>
              <span class="order-price-orig num">${vnd(p.original_price)}</span>
            </div>

            <div class="field">
              <label>Hình thức nhận gói</label>
              <div class="mode-toggle">
                <button type="button" class="mode-btn active" id="modeUpgrade" onclick="setUpgradeMode('upgrade_existing')">Nâng cấp chính chủ</button>
                <button type="button" class="mode-btn" id="modeNew" onclick="setUpgradeMode('new_account')">Shop cấp TK mới</button>
              </div>
            </div>

            <div class="field" id="upgradeEmailField">
              <label>Email Google cần nâng cấp *</label>
              <input class="input" id="ordUpgradeEmail" type="email" value="${esc(prefillEmail)}" placeholder="emailgoogle@gmail.com (KHÔNG cần mật khẩu)" required />
            </div>

            <div class="field">
              <label>Email nhận thông tin &amp; tra cứu đơn *</label>
              <input class="input" id="ordEmail" type="email" value="${esc(prefillEmail)}" placeholder="you@gmail.com" required />
            </div>

            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div class="field">
                <label>Họ tên</label>
                <input class="input" id="ordName" placeholder="Nguyễn Văn A" />
              </div>
              <div class="field">
                <label>Zalo / SĐT</label>
                <input class="input" id="ordPhone" placeholder="09xx xxx xxx" />
              </div>
            </div>

            <div class="field">
              <label>Số lượng</label>
              <div class="qty-row">
                <button type="button" class="qty-btn" onclick="changeQty(-1)">−</button>
                <strong id="ordQty" class="num" style="min-width:26px;text-align:center">1</strong>
                <button type="button" class="qty-btn" onclick="changeQty(1)">+</button>
              </div>
            </div>

            <div class="field">
              <label>Mã giảm giá (nếu có)</label>
              <div style="display:flex;gap:8px">
                <input class="input" id="ordCoupon" placeholder="VD: CHAOBAN10K" />
                <button type="button" class="btn btn-outline" onclick="applyCoupon()">Áp dụng</button>
              </div>
              <div id="couponMsg" style="font-size:12px;margin-top:4px;color:#059669"></div>
            </div>

            <div class="field">
              <label>Ghi chú cho shop</label>
              <textarea class="textarea" id="ordNote" placeholder="Ghi chú thêm (không ghi mật khẩu)..."></textarea>
            </div>

            <div class="summary-box" id="ordSummary"></div>

            <button class="btn btn-emerald btn-lg" style="width:100%" type="submit" id="ordSubmitBtn">
              🛒 Đặt Order &amp; Lấy mã QR thanh toán
            </button>
            <button class="btn btn-outline" style="width:100%;margin-top:8px" type="button" onclick="addToCart()">
              + Thêm vào giỏ hàng
            </button>
            <div style="font-size:12px;color:#64748b;text-align:center;margin-top:10px">
              ✓ Không cần tạo tài khoản · ✓ Bảo hành BH24H · ✓ QR TPBank
            </div>
          </form>
        </div>
      </div>

      <!-- Reviews -->
      <div style="margin-top:22px;border-top:1px solid #e5e7eb;padding-top:18px">
        <h4 style="margin:0 0 10px;font-size:16px">Đánh giá khách hàng (${reviews.length})</h4>
        <div id="reviewList">
          ${reviews.length ? reviews.map((r) => `
            <div class="review-item">
              <div class="review-head">
                <strong>${esc(r.author_name)}</strong>
                <span class="star-txt">${"★".repeat(r.rating)}</span>
              </div>
              <div style="color:#334155">${esc(r.comment)}</div>
            </div>`).join("") : `<div style="color:#64748b;font-size:13.5px">Chưa có đánh giá nào.</div>`}
        </div>
        <form onsubmit="submitReview(event)" style="margin-top:14px;background:#f8fafc;border:1px solid #e5e7eb;border-radius:12px;padding:12px">
          <strong style="font-size:13.5px">Gửi đánh giá của bạn</strong>
          <div style="display:grid;grid-template-columns:1fr 120px;gap:8px;margin:8px 0">
            <input class="input" id="revName" placeholder="Tên của bạn" required />
            <select class="select" id="revRating">
              <option value="5">5 sao</option>
              <option value="4">4 sao</option>
              <option value="3">3 sao</option>
            </select>
          </div>
          <div style="display:flex;gap:8px">
            <input class="input" id="revComment" placeholder="Chia sẻ trải nghiệm..." required />
            <button class="btn btn-primary btn-sm" type="submit">Gửi</button>
          </div>
        </form>
      </div>
    `;

    updateOrderSummary();
  }

  window.setUpgradeMode = (mode) => {
    activeUpgradeMode = mode;
    document.getElementById("modeUpgrade").classList.toggle("active", mode === "upgrade_existing");
    document.getElementById("modeNew").classList.toggle("active", mode === "new_account");
    const field = document.getElementById("upgradeEmailField");
    const input = document.getElementById("ordUpgradeEmail");
    field.classList.toggle("hidden", mode === "new_account");
    input.required = mode === "upgrade_existing";
  };

  window.changeQty = (delta) => {
    activeQty = Math.max(1, Math.min(50, activeQty + delta));
    document.getElementById("ordQty").textContent = activeQty;
    updateOrderSummary();
  };

  function updateOrderSummary() {
    if (!activeProduct) return;
    const subtotal = activeProduct.sale_price * activeQty;
    const discount = activeCoupon ? Math.min(activeCoupon.discount_amount, subtotal) : 0;
    const total = Math.max(0, subtotal - discount);
    const el = document.getElementById("ordSummary");
    if (!el) return;
    el.innerHTML = `
      <div class="summary-row"><span>Đơn giá (${activeQty} gói)</span><strong class="num">${vnd(subtotal)}</strong></div>
      ${discount ? `<div class="summary-row" style="color:#059669"><span>Giảm giá (${esc(activeCoupon.code)})</span><strong class="num">-${vnd(discount)}</strong></div>` : ""}
      <div class="summary-row summary-total"><span>Tổng thanh toán</span><span class="num">${vnd(total)}</span></div>
    `;
  }

  window.applyCoupon = async () => {
    const code = document.getElementById("ordCoupon").value.trim().toUpperCase();
    const msg = document.getElementById("couponMsg");
    if (!code) return;
    try {
      const subtotal = activeProduct.sale_price * activeQty;
      const res = await storeApi({ action: "validate_coupon", code, subtotal });
      activeCoupon = { code: res.code, discount_amount: res.discount_amount };
      msg.style.color = "#059669";
      msg.textContent = `Đã áp dụng mã ${res.code}: giảm ${vnd(res.discount_amount)}`;
      updateOrderSummary();
    } catch (e) {
      activeCoupon = null;
      msg.style.color = "#dc2626";
      msg.textContent = e.message;
      updateOrderSummary();
    }
  };

  window.submitOrder = async (e) => {
    e.preventDefault();
    const btn = document.getElementById("ordSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Đang tạo đơn...";
    try {
      const res = await storeApi({
        action: "create_order",
        product_id: activeProduct.id,
        quantity: activeQty,
        customer_name: document.getElementById("ordName").value.trim(),
        customer_email: document.getElementById("ordEmail").value.trim(),
        customer_phone: document.getElementById("ordPhone").value.trim(),
        upgrade_mode: activeUpgradeMode,
        upgrade_email: document.getElementById("ordUpgradeEmail")?.value.trim() || "",
        note: document.getElementById("ordNote").value.trim(),
        coupon_code: activeCoupon?.code || "",
      });
      window.closeModal("productModal");
      showPaymentModal(res.order, res.payment);
      toast(`Đã tạo đơn ${res.order.order_code}`);
    } catch (err) {
      toast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = "🛒 Đặt Order & Lấy mã QR thanh toán";
    }
  };

  function showPaymentModal(order, payment) {
    document.getElementById("paymentBody").innerHTML = `
      <div class="qr-card">
        <div style="font-size:13px;color:#475569;margin-bottom:8px">
          Đơn hàng <strong style="color:#0f172a">${esc(order.order_code)}</strong> ·
          <span class="status-pill st-${esc(order.status)}">${esc(STATUS_LABELS[order.status] || order.status)}</span>
        </div>
        <img class="qr-img" src="${esc(payment.qr_url)}" onerror="this.onerror=null;this.src='${esc(cfg.FALLBACK_QR_IMAGE)}'" alt="VietQR TPBank" />
        <div style="font-size:12px;color:#64748b;margin-top:8px">Quét bằng app Ngân hàng bất kỳ (VietQR / Napas 247)</div>

        <div class="copy-row">
          <div><div style="font-size:11px;color:#64748b">Ngân hàng</div><strong>${esc(payment.bank_name)}</strong></div>
          <div><div style="font-size:11px;color:#64748b">Chủ tài khoản</div><strong>${esc(payment.account_name)}</strong></div>
        </div>
        <div class="copy-row">
          <div><div style="font-size:11px;color:#64748b">Số tài khoản</div><strong class="num">${esc(payment.account_number)}</strong></div>
          <button class="btn btn-sm btn-outline" onclick="copyText('${esc(payment.account_number)}','Đã chép STK')">Chép</button>
        </div>
        <div class="copy-row">
          <div><div style="font-size:11px;color:#64748b">Số tiền</div><strong class="num" style="color:#059669">${vnd(payment.amount)}</strong></div>
          <button class="btn btn-sm btn-outline" onclick="copyText('${payment.amount}','Đã chép số tiền')">Chép</button>
        </div>
        <div class="copy-row">
          <div><div style="font-size:11px;color:#64748b">Nội dung chuyển khoản</div><strong>${esc(payment.transfer_content)}</strong></div>
          <button class="btn btn-sm btn-outline" onclick="copyText('${esc(payment.transfer_content)}','Đã chép nội dung')">Chép</button>
        </div>

        <div class="info-box" style="margin-top:12px;text-align:left">
          Sau khi chuyển khoản, Admin sẽ xác nhận và nâng cấp đơn Order của bạn trong 5–30 phút (08:00–22:00). Lưu lại mã đơn <strong>${esc(order.order_code)}</strong> để tra cứu.
        </div>
      </div>
    `;
    document.getElementById("paymentModal").classList.remove("hidden");
  }

  window.submitReview = async (e) => {
    e.preventDefault();
    try {
      const res = await storeApi({
        action: "submit_review",
        product_id: activeProduct.id,
        author_name: document.getElementById("revName").value.trim(),
        rating: Number(document.getElementById("revRating").value),
        comment: document.getElementById("revComment").value.trim(),
      });
      toast("Cảm ơn bạn đã gửi đánh giá!");
      const list = document.getElementById("reviewList");
      const r = res.review;
      list.insertAdjacentHTML("afterbegin", `
        <div class="review-item">
          <div class="review-head"><strong>${esc(r.author_name)}</strong><span class="star-txt">${"★".repeat(r.rating)}</span></div>
          <div style="color:#334155">${esc(r.comment)}</div>
        </div>`);
      e.target.reset();
    } catch (err) {
      toast(err.message);
    }
  };

  // Cart
  window.addToCart = () => {
    if (!activeProduct) return;
    const existing = cart.find((x) => x.id === activeProduct.id);
    if (existing) existing.quantity += activeQty;
    else {
      cart.push({
        id: activeProduct.id,
        name: activeProduct.short_name,
        sale_price: activeProduct.sale_price,
        quantity: activeQty,
      });
    }
    saveCart();
    toast("Đã thêm vào giỏ hàng");
  };

  window.openCartModal = () => {
    const body = document.getElementById("cartBody");
    if (cart.length === 0) {
      body.innerHTML = `<div style="text-align:center;color:#64748b;padding:24px">Giỏ hàng đang trống.</div>`;
    } else {
      const total = cart.reduce((s, i) => s + i.sale_price * i.quantity, 0);
      body.innerHTML = `
        <div style="display:grid;gap:10px">
          ${cart.map((item, idx) => `
            <div style="display:flex;justify-content:space-between;align-items:center;border:1px solid #e5e7eb;border-radius:10px;padding:10px 12px">
              <div>
                <strong>${esc(item.name)}</strong>
                <div style="font-size:12.5px;color:#64748b" class="num">${vnd(item.sale_price)} × ${item.quantity}</div>
              </div>
              <div style="display:flex;gap:6px">
                <button class="btn btn-sm btn-primary" onclick="closeModal('cartModal');openProductById('${item.id}')">Đặt</button>
                <button class="btn btn-sm btn-outline" onclick="removeCartItem(${idx})">×</button>
              </div>
            </div>`).join("")}
        </div>
        <div class="summary-box">
          <div class="summary-row summary-total"><span>Tạm tính</span><span class="num">${vnd(total)}</span></div>
        </div>
      `;
    }
    document.getElementById("cartModal").classList.remove("hidden");
  };

  window.removeCartItem = (idx) => {
    cart.splice(idx, 1);
    saveCart();
    window.openCartModal();
  };

  // Lookup
  window.openLookupModal = () => document.getElementById("lookupModal").classList.remove("hidden");

  window.handleLookup = async (e) => {
    e.preventDefault();
    const result = document.getElementById("lookupResult");
    result.innerHTML = `<div style="color:#64748b;font-size:13.5px">Đang tra cứu...</div>`;
    try {
      const res = await storeApi({
        action: "lookup_order",
        order_code: document.getElementById("lookupCode").value.trim(),
        email: document.getElementById("lookupEmail").value.trim(),
      });
      const o = res.order;
      result.innerHTML = `
        <div style="border:1px solid #e5e7eb;border-radius:12px;padding:14px;background:#f8fafc;font-size:13.5px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong>${esc(o.order_code)}</strong>
            <span class="status-pill st-${esc(o.status)}">${esc(STATUS_LABELS[o.status] || o.status)}</span>
          </div>
          <div><strong>Sản phẩm:</strong> ${esc(o.product_name)} (×${o.quantity})</div>
          <div><strong>Tổng tiền:</strong> <span class="num" style="color:#059669;font-weight:700">${vnd(o.total_amount)}</span></div>
          ${o.upgrade_email ? `<div><strong>Email nâng cấp:</strong> ${esc(o.upgrade_email)}</div>` : ""}
          ${o.delivered_info ? `<div style="margin-top:8px;padding:8px 10px;background:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px"><strong>Thông tin bàn giao:</strong><br/>${esc(o.delivered_info)}</div>` : ""}
          ${res.payment ? `<button class="btn btn-emerald btn-sm" style="margin-top:10px;width:100%" id="reopenQrBtn">Hiện mã QR thanh toán</button>` : ""}
        </div>`;
      if (res.payment) {
        document.getElementById("reopenQrBtn").onclick = () => {
          window.closeModal("lookupModal");
          showPaymentModal(o, res.payment);
        };
      }
    } catch (err) {
      result.innerHTML = `<div style="color:#dc2626;font-size:13.5px">${esc(err.message)}</div>`;
    }
  };

  // Customer Auth (separate from Admin)
  window.openAccountModal = async () => {
    const body = document.getElementById("accountBody");
    if (currentSession?.user) {
      document.getElementById("accountModalTitle").textContent = "Tài khoản của bạn";
      body.innerHTML = `<div style="margin-bottom:12px;font-size:13.5px">Đăng nhập với: <strong>${esc(currentSession.user.email)}</strong></div><div id="myOrdersBox" style="margin-bottom:14px;color:#64748b;font-size:13px">Đang tải đơn hàng...</div><button class="btn btn-outline" style="width:100%" onclick="logoutCustomer()">Đăng xuất</button>`;
      document.getElementById("accountModal").classList.remove("hidden");
      try {
        const res = await storeApi({ action: "get_my_orders" });
        const box = document.getElementById("myOrdersBox");
        box.innerHTML = res.orders.length
          ? res.orders.map((o) => `
            <div style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:8px;color:#0f172a">
              <div style="display:flex;justify-content:space-between"><strong>${esc(o.order_code)}</strong><span class="status-pill st-${esc(o.status)}">${esc(STATUS_LABELS[o.status] || o.status)}</span></div>
              <div style="font-size:12.5px;margin-top:4px">${esc(o.product_name)} · <span class="num">${vnd(o.total_amount)}</span></div>
              ${o.delivered_info ? `<div style="font-size:12px;color:#065f46;margin-top:4px">Bàn giao: ${esc(o.delivered_info)}</div>` : ""}
            </div>`).join("")
          : "Bạn chưa có đơn hàng nào.";
      } catch (e) {
        document.getElementById("myOrdersBox").textContent = e.message;
      }
      return;
    }

    document.getElementById("accountModalTitle").textContent = "Tài khoản khách hàng";
    body.innerHTML = `
      <p style="font-size:13px;color:#64748b;margin:0 0 12px">Bạn vẫn có thể mua hàng &amp; tra cứu đơn <strong>không cần tài khoản</strong>. Đăng nhập để lưu lịch sử đơn hàng thuận tiện hơn.</p>
      <div class="mode-toggle">
        <button type="button" class="mode-btn active" id="authLoginTab" onclick="setAuthTab('login')">Đăng nhập</button>
        <button type="button" class="mode-btn" id="authRegTab" onclick="setAuthTab('register')">Đăng ký</button>
      </div>
      <form onsubmit="handleCustomerAuth(event)" data-mode="login" id="custAuthForm">
        <div class="field"><label>Email</label><input class="input" id="authEmail" type="email" required /></div>
        <div class="field"><label>Mật khẩu</label><input class="input" id="authPass" type="password" minlength="6" required /></div>
        <button class="btn btn-primary" style="width:100%" id="authSubmitBtn" type="submit">Đăng nhập</button>
      </form>
      <div id="authMsg" style="font-size:12.5px;margin-top:8px;color:#dc2626"></div>
    `;
    document.getElementById("accountModal").classList.remove("hidden");
  };

  window.setAuthTab = (mode) => {
    document.getElementById("custAuthForm").dataset.mode = mode;
    document.getElementById("authLoginTab").classList.toggle("active", mode === "login");
    document.getElementById("authRegTab").classList.toggle("active", mode === "register");
    document.getElementById("authSubmitBtn").textContent = mode === "login" ? "Đăng nhập" : "Tạo tài khoản";
  };

  window.handleCustomerAuth = async (e) => {
    e.preventDefault();
    const mode = e.target.dataset.mode;
    const email = document.getElementById("authEmail").value.trim();
    const password = document.getElementById("authPass").value;
    const msg = document.getElementById("authMsg");
    msg.textContent = "";
    try {
      if (mode === "login") {
        const { data, error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
        currentSession = data.session;
        updateAccountBtn();
        toast("Đăng nhập thành công");
        window.openAccountModal();
      } else {
        const { data, error } = await sb.auth.signUp({ email, password });
        if (error) throw error;
        if (data.session) {
          currentSession = data.session;
          updateAccountBtn();
          window.openAccountModal();
        } else {
          msg.style.color = "#059669";
          msg.textContent = "Đã tạo tài khoản! Vui lòng kiểm tra email để xác nhận.";
        }
      }
    } catch (err) {
      msg.style.color = "#dc2626";
      msg.textContent = err.message;
    }
  };

  window.logoutCustomer = async () => {
    await sb.auth.signOut();
    currentSession = null;
    updateAccountBtn();
    window.closeModal("accountModal");
    toast("Đã đăng xuất");
  };

  function updateAccountBtn() {
    const btn = document.getElementById("accountBtn");
    btn.textContent = currentSession?.user ? `👤 ${currentSession.user.email.split("@")[0]}` : "👤 Đăng nhập";
  }

  async function init() {
    saveCart();
    const { data } = await sb.auth.getSession();
    currentSession = data?.session || null;
    updateAccountBtn();
    await loadProducts();
  }

  init();
})();
