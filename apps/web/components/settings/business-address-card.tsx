"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { FieldMessage } from "~/components/ui/field-message";
import { Spinner } from "~/components/ui/icons/spinner";
import { toast } from "~/components/ui/toast";
import { useBusinessAddress } from "~/providers/settings";

import { type AddressDraft, AddressFields, addressProblems, emptyAddress, FieldRows } from "../account/party/party-fields";
import { addressFromPlace } from "../entities/business-address";

// the business address on Settings, on an ivory card: PIN, town, district, state and the lines, each label left and its
// box right, then Save address. Filled once from what's saved (a live refresh never overwrites what's typed). A cash
// sale's, a new godown's and a new employee's address start from it
export function BusinessAddressCard() {
  const t = useTranslations("settings");
  const tc = useTranslations("transactions.chat");
  const { place, loading, loadFailed, save, saving } = useBusinessAddress();
  const [draft, setDraft] = useState<AddressDraft | null>(null);
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // the saved address, once it loads
  useEffect(() => {
    if (!place || draft) return;
    setDraft(addressFromPlace(place, emptyAddress(true)));
  }, [place, draft]);

  // what's missing or wrong (no GSTIN here)
  const { gstin: _gstin, ...problems } = draft ? addressProblems(draft) : { gstin: false };
  const ok = !!draft && Object.values(problems).every((bad) => !bad);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setTried(true);
    if (!draft || !ok) return;
    try {
      await save({
        addressLine1: draft.addressLine1.trim(),
        addressLine2: draft.addressLine2.trim(),
        landmark: draft.landmark.trim(),
        city: draft.city.trim(),
        district: draft.district.trim(),
        state: draft.state.trim(),
        stateCode: draft.stateCode!,
        postalCode: draft.postalCode,
      });
      setTried(false);
      toast.success(t("addressSaved"));
    } catch {
      setError(t("saveError"));
    }
  }

  return (
    <section
      aria-labelledby="settings-address"
      className="@container flex flex-col gap-4 rounded-control bg-ivory p-4 text-chestnut"
    >
      <h2 id="settings-address" className="text-xs font-semibold uppercase tracking-[0.16em] text-chestnut/60">
        {t("businessAddress")}
      </h2>
      {!draft ? (
        <p className="flex items-center gap-2">{loadFailed ? t("saveError") : loading && <Spinner />}</p>
      ) : (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          {/* the address, PIN first (it fills in the town, district and state) */}
          <FieldRows>
            <AddressFields
              single
              required
              address={draft}
              index={0}
              count={1}
              tried={tried}
              onChange={(patch) => {
                setError(null);
                setDraft((d) => (d ? { ...d, ...patch } : d));
              }}
              onRestart={() => setTried(false)}
              onRemove={() => undefined}
              onMakeDefault={() => undefined}
            />
          </FieldRows>

          {/* Save address, on the right (full width on a phone), and what's missing or went wrong under it */}
          <div className="flex flex-col gap-2 sm:items-end">
            <button
              type="submit"
              aria-busy={saving}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-control bg-chestnut px-5 text-sm font-semibold text-ivory aria-busy:opacity-80 sm:w-auto"
            >
              {saving && <Spinner className="size-4" />} {t("saveAddress")}
            </button>
            {tried && !ok && <FieldMessage className="mt-0">{tc("oldLoanFill")}</FieldMessage>}
            {error && <FieldMessage className="mt-0">{error}</FieldMessage>}
          </div>
        </form>
      )}
    </section>
  );
}
