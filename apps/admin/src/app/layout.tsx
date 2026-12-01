import type { Metadata, Viewport } from 'next';
import './globals.css';
import { ThemeProvider } from '@/components/ThemeProvider';
import NotificationsProvider from '@/components/NotificationsProvider';
import AdminShell from '@/components/AdminShell';
import PWARegister from '@/components/PWARegister';

export const metadata: Metadata = {
  title: 'ABSHER BI — لوحة الإدارة',
  description: 'لوحة تحكم إدارة أبشر بي',
  manifest: '/manifest.json',
  applicationName: 'ABSHER BI',
  appleWebApp: { capable: true, statusBarStyle: 'black-translucent', title: 'ABSHER BI' },
  icons: {
    icon: [
      { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/icons/icon-192.png', sizes: '192x192' }],
  },
};

export const viewport: Viewport = {
  themeColor: '#0a0a0a',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" data-theme="dark" data-app="admin" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var saved = localStorage.getItem('absher_theme') || 'dark';
                  document.documentElement.setAttribute('data-theme', saved);
                } catch(e) {}
              })();
            `,
          }}
        />
      </head>
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
      </head>
      <body>
        <ThemeProvider>
          <AdminShell><NotificationsProvider>{children}</NotificationsProvider></AdminShell>
          <PWARegister />
        </ThemeProvider>
      </body>
    </html>
  );
}
