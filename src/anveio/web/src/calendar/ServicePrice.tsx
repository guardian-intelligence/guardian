import { dollars, type Offer } from "./discoverModel";
export function ServicePrice({ offer }: { offer: Offer | undefined }) {
  if (!offer) return null;
  return (
    <div className="av-stack av-offer">
      <strong>
        {dollars(offer.priceInCents)}
        {offer.newClientDiscountPercent
          ? " · " + offer.newClientDiscountPercent + "% off for new clients"
          : ""}
      </strong>
      <small>
        Listed on Anveio Discover.{" "}
        {offer.priceInCents !== 0 && "Confirm pricing with the host. No payment is collected here."}
      </small>
    </div>
  );
}
