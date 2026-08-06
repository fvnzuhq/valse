document.addEventListener('alpine:init', () => {
  Alpine.store('checkout', {
    open: false, item: null, email: '', loading: false, error: '', summary: '',
    start(item) {
      this.item = item; this.email = ''; this.error = ''; this.loading = false;
      this.summary = `${item.rank} · ${item.region} · Level ${item.level} — $${item.price.toFixed(2)}`;
      this.open = true;
    },
    close() { this.open = false; },
    async confirm() {
      if (!this.email || !this.email.includes('@')) { this.error = 'Enter a valid email for your receipt.'; return; }
      this.loading = true; this.error = '';
      try {
        const r = await fetch('/api/buy', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fp: this.item.fp, kind: this.item.kind, region: this.item.region, email: this.email }),
        });
        const data = await r.json();
        if (!r.ok || !data.ok) {
          this.error = data.error || 'Could not reserve this account. Please pick another.';
          this.loading = false; return;
        }
        window.location.href = '/order/' + data.token;
      } catch (e) {
        this.error = 'Network error. Try again.'; this.loading = false;
      }
    },
  });
});

function shop() {
  return {
    kind: 'skinned', region: '', regions: [], items: [], loading: true, busy: null,
    async init() { await Promise.all([this.loadRegions(), this.load()]); },
    async setKind(k) { this.kind = k; this.region = ''; await Promise.all([this.loadRegions(), this.load()]); },
    async loadRegions() {
      try { const r = await fetch('/api/regions?kind=' + this.kind); const d = await r.json(); this.regions = d.regions || []; }
      catch (e) { this.regions = []; }
    },
    async load() {
      this.loading = true;
      try {
        const q = new URLSearchParams({ kind: this.kind }); if (this.region) q.set('region', this.region);
        const r = await fetch('/api/stock?' + q.toString()); const d = await r.json();
        this.items = d.items || [];
      } catch (e) { this.items = []; }
      this.loading = false;
    },
    buy(it) { this.busy = it.fp; Alpine.store('checkout').start(it); setTimeout(() => this.busy = null, 400); },
  };
}
