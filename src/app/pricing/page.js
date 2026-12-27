import { getPublishedPublicCatalog } from '@/app/actions/saasPublic';
import PublicPricingClient from '@/components/SaaS/PublicPricing/PublicPricingClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Pricing Plans | SPC Workspace CRM',
  description: 'Explore SPC Workspace plans from ₹99 to ₹1,199 per user/month, Custom per-module options, Hybrid bundles, and company-level branch packs.',
  alternates: { canonical: '/pricing' },
  openGraph: {
    title: 'SPC Workspace Pricing Plans',
    description: 'Transparent SaaS pricing for CRM, Calling, Attendance, Field Force, Payroll, GST Billing and AI.',
    type: 'website',
  },
};

export default async function PricingPage() {
  const catalog = await getPublishedPublicCatalog();
  const prices = (catalog.plans || []).map(p => Number(p.rate || 0)).filter(n => n > 0);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'SPC Workspace CRM',
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web, Android, iOS, Windows',
    ...(prices.length > 0 ? {
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: 'INR',
        lowPrice: Math.min(...prices),
        highPrice: Math.max(...prices),
        offerCount: prices.length,
      },
    } : {}),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <PublicPricingClient catalog={catalog} />
    </>
  );
}
