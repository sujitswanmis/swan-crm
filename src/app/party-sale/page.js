import React, { Suspense } from 'react';
import PublicPartySaleForm from '@/components/Orders/PublicPartySaleForm';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Party Sale Portal — Retail Customer Registration',
  description: 'Submit retail customer sales and check PIN-protected approval status.'
};

export default function PartySalePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-600 text-sm p-6">
          Loading Party Sale Portal...
        </div>
      }
    >
      <PublicPartySaleForm />
    </Suspense>
  );
}
