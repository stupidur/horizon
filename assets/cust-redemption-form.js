if (!customElements.get('redemption-form')) {
  customElements.define('redemption-form', class extends HTMLElement {
    connectedCallback() {
      if (this.listener) return;
      this.form = this.querySelector('form');
      this.button = this.querySelector('[type="submit"]');
      this.status = this.querySelector('[role="status"]');
      this.label = this.button.textContent;
      this.email = this.form.elements.email;
      this.onEmailInput = () => this.validateEmail();
      this.onEmailBlur = () => {
        this.email.value = this.email.value.trim();
        this.validateEmail();
      };
      this.email.addEventListener('input', this.onEmailInput);
      this.email.addEventListener('blur', this.onEmailBlur);
      this.validateEmail();
      this.listener = (event) => this.submit(event);
      this.form.addEventListener('submit', this.listener);
      this.button.disabled = !this.endpoint();
      if (this.button.disabled) {
        this.status.textContent = '表單暫未開放提交，請稍後再試。';
        this.status.setAttribute('data-error', '');
      }
    }

    disconnectedCallback() {
      this.form?.removeEventListener('submit', this.listener);
      this.email?.removeEventListener('input', this.onEmailInput);
      this.email?.removeEventListener('blur', this.onEmailBlur);
      this.listener = null;
      this.controller?.abort();
    }

    endpoint() {
      try {
        const url = new URL(this.dataset.endpoint);
        return url.origin === 'https://script.google.com' && /^\/macros\/s\/[\w-]+\/exec$/.test(url.pathname) && !url.search && !url.hash ? url.href : null;
      } catch { return null; }
    }

    validateEmail() {
      this.email.setCustomValidity('');
      if (this.email.value && (this.email.validity.typeMismatch || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.value))) {
        this.email.setCustomValidity('請輸入有效的電子郵件地址，例如 sample@example.com。');
      }
    }

    async submit(event) {
      event.preventDefault();
      this.validateEmail();
      if (this.busy || !this.endpoint() || !this.form.reportValidity()) return;
      const values = Object.fromEntries(new FormData(this.form));
      // Never put PII in URLs or persist it in browser storage.
      values.source_url = location.origin + location.pathname;
      const fingerprint = JSON.stringify(values);
      if (fingerprint !== this.fingerprint) {
        this.requestId = crypto.randomUUID();
        this.fingerprint = fingerprint;
      }
      values.request_id = this.requestId;
      this.busy = true;
      this.button.disabled = true;
      this.button.textContent = this.dataset.submitting;
      this.form.setAttribute('aria-busy', 'true');
      this.status.textContent = '';
      this.status.removeAttribute('data-error');
      this.controller = new AbortController();
      const timer = setTimeout(() => this.controller.abort(), 30000);
      try {
        // URLSearchParams keeps this a simple POST without a JSON preflight.
        // Opaque no-cors responses cannot confirm that the row was saved.
        const response = await fetch(this.endpoint(), {
          method: 'POST', body: new URLSearchParams(values),
          credentials: 'omit', redirect: 'follow', signal: this.controller.signal,
        });
        if (!response.ok) throw new Error('http');
        const result = await response.json();
        if (result.request_id !== this.requestId) throw new Error('response');
        if (result.ok !== true) {
          const messages = {
            validation: '請確認必填資料、手機號碼及電子郵件格式。',
            duplicate: '此資料已申請過本次活動，請勿重複申請。',
            closed: '本次活動暫停接受申請。',
            busy: '目前申請人數較多，請稍後重試。',
          };
          this.status.textContent = messages[result.code] || this.dataset.error;
          this.status.setAttribute('data-error', '');
          return;
        }
        this.form.reset();
        this.fingerprint = null;
        this.requestId = null;
        this.status.textContent = this.dataset.success;
      } catch {
        // Preserve both the fields and request ID when the result is uncertain.
        this.status.textContent = this.dataset.error;
        this.status.setAttribute('data-error', '');
      } finally {
        clearTimeout(timer);
        this.busy = false;
        this.button.disabled = !this.endpoint();
        this.button.textContent = this.label;
        this.form.removeAttribute('aria-busy');
        this.status.focus();
      }
    }
  });
}
