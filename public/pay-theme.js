// Applies the checkout theme before paint: buyer's own choice, else the link's theme (data-default). See src/components/PayTheme.tsx.
try {
  var t = localStorage.getItem("shyftpay-pay-theme");
  if (t !== "light" && t !== "dark") t = document.currentScript.getAttribute("data-default");
  if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
} catch (e) {}
