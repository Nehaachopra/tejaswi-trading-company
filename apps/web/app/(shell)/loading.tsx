import { getTranslations } from "next-intl/server";

import { Spinner } from "~/components/ui/icons/spinner";

// while a page is on its way (opened from a link, or being built): the header and bars stay, the page area shows the
// spinner with Loading…, as the pages' own loading lines do
export default async function Loading() {
  const t = await getTranslations("common");
  return (
    <p role="status" className="mt-16 flex items-center justify-center gap-2 text-ivory/70">
      <Spinner /> {t("loading")}
    </p>
  );
}
