import { PreloadSuccessSound } from "~/components/ui/success-sound";

// every transaction and order form: the success sound loads as the form opens, ready for its success card
export default function TransactionLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PreloadSuccessSound />
      {children}
    </>
  );
}
