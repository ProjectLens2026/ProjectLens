import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'CPMreview — Construction Schedule Tracking',
  description: 'Compare construction schedule updates with your baseline, check milestone delays and see upcoming work in Primavera P6 XER or Microsoft Project XML files.',
  icons: {
    icon: [
      { url: '/favicon.svg', type: 'image/svg+xml' },
      { url: '/favicon-32.png', sizes: '32x32', type: 'image/png' },
      { url: '/favicon-16.png', sizes: '16x16', type: 'image/png' },
    ],
    apple: '/apple-touch-icon.png',
  },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  )
}
