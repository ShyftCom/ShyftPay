/*! ShyftPay.js v1 — hosted card fields for merchant pages (SANDBOX).
 *  Card details are typed inside an iframe served by ShyftPay. This script never sees them: it only receives
 *  status messages (ready / resize / succeeded / failed / requires_action).
 *
 *  1) On your server, create a payment with your secret key (POST /api/v1/payments) and send its `id` to the page.
 *  2) On the page:
 *       <script src="https://YOUR-SHYFTPAY-HOST/sdk/shyftpay.js"></script>
 *       <div id="pay"></div>
 *       <script>
 *         var sp = ShyftPay();
 *         sp.mountCheckout({ paymentId: "…", container: "#pay",
 *           onSuccess: function (e) { location.href = "/thanks"; }, onFailure: function () {} });
 *       </script>
 *  Or declaratively: <div data-shyftpay-payment="PAYMENT_ID"></div>
 *  Always confirm the final status on your server (GET /api/v1/payments/:id or the payment.succeeded webhook): never trust the browser alone.
 */
(function (global) {
  "use strict";
  var scriptEl = document.currentScript;
  var DEFAULT_ORIGIN = scriptEl && scriptEl.src ? new URL(scriptEl.src).origin : "";
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function ShyftPay(opts) {
    if (!(this instanceof ShyftPay)) return new ShyftPay(opts);
    opts = opts || {};
    var origin = String(opts.origin || DEFAULT_ORIGIN).replace(/\/+$/, "");
    if (!/^https?:\/\/[^/]+$/.test(origin)) throw new Error("ShyftPay: unknown origin; load this script from your ShyftPay host or pass { origin }");
    this.origin = origin;
  }

  ShyftPay.prototype.redirectToCheckout = function (paymentId) {
    if (!UUID.test(String(paymentId))) throw new Error("ShyftPay: invalid paymentId");
    global.location.assign(this.origin + "/pay/" + paymentId);
  };

  ShyftPay.prototype.mountCheckout = function (o) {
    o = o || {};
    var self = this, id = String(o.paymentId || "");
    if (!UUID.test(id)) throw new Error("ShyftPay: invalid paymentId");
    var host = typeof o.container === "string" ? document.querySelector(o.container) : o.container;
    if (!host) throw new Error("ShyftPay: container not found");

    var theme = o.theme === "light" || o.theme === "dark" ? o.theme
      : o.theme === "auto" && global.matchMedia && global.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : o.theme === "auto" ? "light" : "";
    var f = document.createElement("iframe");
    f.src = self.origin + "/embed/pay/" + id + (theme ? "?theme=" + theme : "");
    f.title = o.title || "Secure card payment";
    f.setAttribute("allow", "payment");
    f.setAttribute("referrerpolicy", "strict-origin");
    f.setAttribute("sandbox", "allow-scripts allow-forms allow-same-origin");
    f.style.cssText = "border:0;width:100%;min-height:" + (o.minHeight || 460) + "px;display:block;color-scheme:normal";
    host.appendChild(f);

    function on(ev) {
      if (ev.origin !== self.origin || ev.source !== f.contentWindow) return;
      var d = ev.data;
      if (!d || d.source !== "shyftpay" || d.paymentId !== id) return;
      if (d.type === "resize" && typeof d.height === "number" && d.height > 0 && d.height < 4000) f.style.height = d.height + "px";
      else if (d.type === "ready" && o.onReady) o.onReady({ paymentId: id });
      else if (d.type === "succeeded" && o.onSuccess) o.onSuccess({ paymentId: id, status: d.status });
      else if (d.type === "failed" && o.onFailure) o.onFailure({ paymentId: id });
      else if (d.type === "requires_action") {
        // 3-D Secure runs on the hosted page: send the buyer there (override with onRequiresAction).
        if (o.onRequiresAction) o.onRequiresAction({ paymentId: id, url: self.origin + "/pay/" + id });
        else global.location.assign(self.origin + "/pay/" + id);
      }
    }
    global.addEventListener("message", on);
    return { iframe: f, destroy: function () { global.removeEventListener("message", on); if (f.parentNode) f.parentNode.removeChild(f); } };
  };

  // Declarative mounting: <div data-shyftpay-payment="UUID" data-theme="auto"></div>
  function auto() {
    var nodes = document.querySelectorAll("[data-shyftpay-payment]");
    if (!nodes.length || !DEFAULT_ORIGIN) return;
    var sp = new ShyftPay();
    Array.prototype.forEach.call(nodes, function (n) {
      try {
        sp.mountCheckout({ paymentId: n.getAttribute("data-shyftpay-payment"), container: n, theme: n.getAttribute("data-theme") || "",
          onSuccess: function (e) { n.dispatchEvent(new CustomEvent("shyftpay:success", { bubbles: true, detail: e })); },
          onFailure: function (e) { n.dispatchEvent(new CustomEvent("shyftpay:failure", { bubbles: true, detail: e })); } });
      } catch (err) { if (global.console) console.error(err); }
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", auto); else auto();

  global.ShyftPay = ShyftPay;
})(window);
