/** Shared types for a partner's personified page at /p/<slug>. */

/** The public face of a partner page. No email or phone numbers. */
export type PartnerIdentity = {
  /** URL slug, also the referral value saved on leads from this page. */
  ref: string;
  displayName: string;
  businessName: string | null;
  promoCode: string;
};

/** The fields the site shows. `PartnerIdentity` also fits this shape. */
export type PartnerSummary = Pick<PartnerIdentity, 'displayName' | 'businessName' | 'promoCode'>;
