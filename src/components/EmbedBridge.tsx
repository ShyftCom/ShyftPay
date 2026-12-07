"use client";
import { useEffect } from "react";

/** Talks to the merchant page that framed us (SDK: /sdk/shyftpay.js). Messages carry status only: never card data. */
export default function EmbedBridge({ paymentId, status, attempted, failed }: { paymentId: string; status: string; attempted: boolean; failed: boolean }) {
  useEffect(() => {
    const post = (m: Record<string, unknown>) => window.parent !== window && window.parent.postMessage({ source: "shyftpay", paymentId, ...m }, "*");
    const theme = new URLSearchParams(location.search).get("theme");
    if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
    post({ type: "ready" });
    if (["succeeded", "partially_refunded", "refunded"].includes(status)) post({ type: "succeeded", status });
    else if (status === "requires_authentication") post({ type: "requires_action", url: `${location.origin}/pay/${paymentId}` });
    else if (attempted && failed) post({ type: "failed" });
    const send = () => post({ type: "resize", height: Math.ceil(document.documentElement.getBoundingClientRect().height) });
    send(); const ro = new ResizeObserver(send); ro.observe(document.body);
    return () => ro.disconnect();
  }, [paymentId, status, attempted, failed]);
  return null;
}
