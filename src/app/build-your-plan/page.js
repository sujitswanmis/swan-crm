import { getPublishedPublicCatalog } from '@/app/actions/saasPublic';
import PlanWizardClient from '@/components/SaaS/PublicPricing/PlanWizardClient';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Build Your Plan | SPC Workspace CRM',
  description: 'Smart recommendation wizard comparing Fixed, Custom and Hybrid plans for your team size, branches and required modules.',
  alternates: { canonical: '/build-your-plan' },
};

export default async function BuildYourPlanPage() {
  const catalog = await getPublishedPublicCatalog();
  return <PlanWizardClient catalog={catalog} />;
}
