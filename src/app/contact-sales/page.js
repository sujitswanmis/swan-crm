import { getPublishedPublicCatalog } from '@/app/actions/saasPublic';
import ContactSalesClient from '@/components/SaaS/PublicPricing/ContactSalesClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Contact Sales | SPC Workspace CRM',
  description: 'Request enterprise quotes, custom plans, live demos or onboarding assistance from SPC Workspace.',
  alternates: { canonical: '/contact-sales' },
};

export default async function ContactSalesPage() {
  const catalog = await getPublishedPublicCatalog();
  return <ContactSalesClient catalog={catalog} />;
}
