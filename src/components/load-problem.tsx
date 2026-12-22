"use client";

import { useEffect } from "react";

const KEY = "kalacar.reloaded-at";

/**
 * Shown when a page breaks. The usual cause is a page opened before an update, asking for files the update
 * replaced, so it reloads by itself once; if that doesn't help, the shopper gets a button.
 */
export function LoadProblem({ error }: { error: Error }) {
  useEffect(() => {
    console.error(error);
    const outdated = /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Failed to load chunk/i.test(`${error.name} ${error.message}`);
    if (!outdated) return;
    try {
      if (Date.now() - Number(sessionStorage.getItem(KEY) ?? 0) < 60_000) return;
      sessionStorage.setItem(KEY, String(Date.now()));
      window.location.reload();
    } catch { /* storage unavailable: leave the button */ }
  }, [error]);
  return <main className="coming-soon">
    <h1>This page didn&apos;t load</h1>
    <p>Please try again. Your bag is saved on this phone or computer.</p>
    <button type="button" className="checkout-demo-button" onClick={() => window.location.reload()}>Try again</button>
  </main>;
}
