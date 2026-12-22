(() => {
  function init(root) {
    if (root.dataset.initialized) return;
    root.dataset.initialized = "true";
    const form = root.querySelector("[data-form]");
    if (!form) return;
    const message = root.querySelector("[data-message]");
    const views = root.querySelectorAll("[data-view]");
    const intro = root.querySelector("[data-intro]");
    const closed = root.querySelector("[data-closed]");
    const date = form.elements.pickup_date;
    date.addEventListener("click", () => {
      // Keep native keyboard entry when the browser does not allow a picker.
      try {
        date.showPicker?.();
      } catch {
        date.focus();
      }
    });
    const checkDates = () => {
      const today = new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Asia/Taipei",
      }).format(new Date());
      const { start, end } = root.dataset;
      const active = Boolean(start && end && today >= start && today <= end);
      date.min = start > today ? start : today;
      date.max = end;
      if (!active) {
        intro.hidden = false;
        views.forEach((view) => (view.hidden = true));
      } else if (!closed.hidden || !root.dataset.ready) {
        root.querySelector('[data-view="choices"]').hidden = false;
        root.dataset.ready = "true";
      }
      closed.hidden = active;
      return active;
    };
    checkDates();
    const timer = setInterval(() => {
      if (root.isConnected) checkDates();
      else clearInterval(timer);
    }, 30000);
    window.addEventListener("pageshow", (event) => {
      if (event.persisted && root.isConnected) window.location.reload();
    });
    const show = (name) => {
      if (!checkDates()) return;
      intro.hidden = name !== "choices";
      views.forEach((view) => {
        view.hidden = view.dataset.view !== name;
      });
      const target = root.querySelector(`[data-view="${name}"]`);
      if (name === "success") target.focus({ preventScroll: true });
      (name === "choices" ? root : target).scrollIntoView({ block: "start" });
    };
    root
      .querySelector("[data-open]")
      .addEventListener("click", () => {
        root.querySelector('[value="pickup"]').checked = true;
        show("form");
      });
    root
      .querySelectorAll("[data-back]")
      .forEach((button) =>
        button.addEventListener("click", () => show("choices")),
      );
    const checkout = root.querySelector("[data-checkout]");
    if (checkout && !checkout.disabled) {
      checkout.addEventListener("click", async () => {
        root.querySelector('[value="shipping"]').checked = true;
        const status = root.querySelector("[data-online-message]");
        if (!checkDates()) return;
        const login = root.querySelector("[data-login]");
        if (login) {
          status.textContent = root.dataset.loginPrompt;
          const url = new URL(login.href);
          url.searchParams.set("return_to", location.pathname + location.search);
          login.href = url.href;
          login.hidden = false;
          login.focus();
          return;
        }
        checkout.disabled = true;
        status.textContent = "正在前往結帳…";
        try {
          const base = root.dataset.root.replace(/\/$/, "") + "/";
          const cart = await fetch(base + "cart.js", { cache: "no-store" }).then((r) => {
            if (!r.ok) throw Error();
            return r.json();
          });
          const variant = root.querySelector("[data-variant]").value;
          const trials = cart.items.filter((item) => String(item.product_id) === checkout.dataset.productId);
          if (trials.length && (trials.length > 1 || trials[0].quantity !== 1 || String(trials[0].variant_id) !== variant)) {
            status.textContent = "購物車已有其他規格或多件試用組，請先在購物車調整為一件。";
            checkout.disabled = false;
            return;
          }
          // Persist in Shopify's cart before navigation, including abandoned checkouts.
          if (!trials.length) {
            const added = await fetch(base + "cart/add.js", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                items: [{ id: Number(variant), quantity: 1 }],
              }),
            });
            if (!added.ok) throw Error();
          }
          window.location.assign(base + "checkout");
        } catch (_) {
          status.textContent = "無法前往結帳，請稍後再試。";
          checkout.disabled = false;
        }
      });
    }
    let requestId = "";
    let pendingFingerprint = "";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!checkDates()) return;
      const phone = form.elements.phone;
      const email = form.elements.email;
      email.setCustomValidity(
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim())
          ? ""
          : "請輸入完整的電子郵件地址。",
      );
      phone.setCustomValidity(
        /^[+\d][\d\s()\-]{6,24}$/.test(phone.value.trim())
          ? ""
          : "請輸入有效的聯絡電話。",
      );
      if (!form.reportValidity()) return;
      if (!root.dataset.endpoint || !date.min || !date.max) {
        message.textContent = "目前尚未開放登記，請稍後再試。";
        return;
      }
      const button = form.querySelector('[type="submit"]');
      button.disabled = true;
      message.textContent = "登記提交中，請稍候…";
      const data = Object.fromEntries(new FormData(form).entries());
      data.marketing_consent = form.elements.marketing_consent.checked;
      data.privacy_consent = form.elements.privacy_consent.checked;
      const fingerprint = JSON.stringify(data);
      if (pendingFingerprint && pendingFingerprint !== fingerprint) {
        message.textContent = "上次登記結果尚未確認，請恢復原資料重試或聯絡門市。";
        button.disabled = false;
        return;
      }
      requestId ||=
        window.crypto && crypto.randomUUID
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      data.request_id = requestId;
      try {
        const response = await fetch(root.dataset.endpoint, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(data),
          redirect: "follow",
        });
        if (!response.ok) throw Error();
        const result = await response.json();
        if (result.request_id !== requestId) throw Error();
        if (result.status === "success") {
          show("success");
          form.reset();
          requestId = "";
          pendingFingerprint = "";
          message.textContent = "";
        } else if (["duplicate", "ineligible"].includes(result.status))
          message.textContent = root.dataset.duplicate;
        else if (result.status === "validation")
          message.textContent = "請確認姓名、電話、電子郵件和領取日期。";
        else if (result.status === "busy")
          message.textContent = "目前登記人數較多，請稍後重試。";
        else throw Error();
      } catch (_) {
        pendingFingerprint = fingerprint;
        message.textContent =
          "無法確認登記結果，請重試或聯絡門市；請勿重複填寫新資料。";
      } finally {
        button.disabled = false;
      }
    });
  }
  const scan = () =>
    document.querySelectorAll("[data-trial-form]").forEach(init);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan);
  else scan();
  document.addEventListener("shopify:section:load", scan);
})();
