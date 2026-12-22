"use client";

import { LoadProblem } from "@/components/load-problem";
import "./globals.css";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return <html lang="en" data-theme="light"><body><LoadProblem error={error} /></body></html>;
}
