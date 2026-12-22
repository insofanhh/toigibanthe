import { App } from "@/components/app";
import { Suspense } from "react";
import { BrandLoading } from "@/components/brand-loading";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  const { slug } = await params;
  return (
    <Suspense fallback={<BrandLoading />}>
      <App pathname={slug?.length ? "/" + slug.join("/") : "/"} />
    </Suspense>
  );
}
