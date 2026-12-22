"use client";

import { LoadProblem } from "@/components/load-problem";

export default function PageError({ error }: { error: Error & { digest?: string } }) {
  return <LoadProblem error={error} />;
}
