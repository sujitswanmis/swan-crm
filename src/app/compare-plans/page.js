import { getPublishedPublicCatalog } from '@/app/actions/saasPublic';
import ComparePlansClient from '@/components/SaaS/PublicPricing/ComparePlansClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Compare Plans | SPC Workspace CRM',
  description: 'Side-by-side feature matrix comparing Lite through Infinite plans, controls, branch capacity, and add-on rates.',
  alternates: { canonical: '/compare-plans' },
};

export default async function ComparePlansPage() {
  const catalog = await getPublishedPublicCatalog();
  return <ComparePlansClient catalog={catalog} />;
}
