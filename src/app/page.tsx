import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { CatalogueSeed } from "@/components/catalogue-seed";
import { openShopProducts } from "@/lib/shop-open-products";
import Storefront from "@/components/storefront";
import { siteOrigin } from "@/lib/seo";
import { jsonForScript } from "@/lib/product-seo";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Tells Google the shop's name and address, so searches for "Kalacar" show the site with its name. */
const SITE = { "@context": "https://schema.org", "@graph": [
  { "@type": "Organization", name: "Kalacar", url: siteOrigin(), logo: `${siteOrigin()}/favicon.ico` },
  { "@type": "WebSite", name: "Kalacar", url: siteOrigin() },
] };

/** The murtis follow the page in the same answer, so the catalogue doesn't need its own request first. */
async function Products() {
  await connection();
  return <CatalogueSeed products={await openShopProducts()} />;
}

export default function Home() {
  return <>
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonForScript(SITE) }} />
    <Storefront />
    <Suspense fallback={null}><Products /></Suspense>
  </>;
}
