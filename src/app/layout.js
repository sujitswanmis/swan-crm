import './globals.css';
import { cookies } from 'next/headers';
import { createClient } from '@/utils/supabase/server';
import { getAdminClient } from '@/utils/supabase/adminClient';
import { canUseAdminOnlyThemes, isAdminOnlyTheme } from '@/config/crmTheme';
import PWAInstallPrompt from '@/components/PWAInstallPrompt';
import DesktopZoomControl from '@/components/DesktopZoomControl';
import ClientPlatformSync from '@/components/ClientPlatformSync';
import AppLiveUpdateBanner from '@/components/common/AppLiveUpdateBanner';
import LuxuryMotionEffects from '@/components/LuxuryMotionEffects';
import CyberHudEffects from '@/components/CyberHudEffects';
import GlobalAlertDialog from '@/components/common/GlobalAlertDialog';

export const metadata = {
  title: 'SuPuja Creations',
  description: 'Enterprise CRM & Business Operations - SuPuja Creations',
  applicationName: 'SuPuja Creations',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
    ],
    shortcut: '/favicon.ico',
    apple: '/icon-192x192.png',
  },
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SuPuja Creations',
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport = {
  themeColor: '#0f172a',
  width: 'device-width',
  initialScale: 1,
};

export default async function RootLayout({ children }) {
  let themeClass = '';
  try {
    const cookieStore = await cookies();
    const theme = cookieStore.get('crm-theme')?.value;
    if (theme && theme !== 'default') {
      if (isAdminOnlyTheme(theme)) {
        try {
          const supabase = await createClient();
          const { data: { user } } = await supabase.auth.getUser();
          if (user) {
            const adminClient = getAdminClient();
            const { data: roleRow } = await adminClient
              .from('user_roles')
              .select('role, module_access')
              .eq('user_id', user.id)
              .maybeSingle();
            if (canUseAdminOnlyThemes({
              userRole: roleRow?.role || '',
              moduleAccess: roleRow?.module_access || {},
              userEmail: user.email || '',
            })) {
              themeClass = theme;
            }
          }
        } catch (_e) {
          themeClass = '';
        }
      } else {
        themeClass = theme;
      }
    }
  } catch (_e) {}

  return (
    <html lang="en" className={themeClass} suppressHydrationWarning>
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <meta name="apple-mobile-web-app-title" content="SuPuja Creations" />
        <link rel="apple-touch-icon" href="/icon-192x192.png" />
      </head>
      <body suppressHydrationWarning>
        <CyberHudEffects />
        <AppLiveUpdateBanner />
        {children}
        <ClientPlatformSync />
        <PWAInstallPrompt />
        <DesktopZoomControl variant="headless" />
        <LuxuryMotionEffects />
        <GlobalAlertDialog />
      </body>
    </html>
  );
}
