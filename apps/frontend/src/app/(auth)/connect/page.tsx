// app/connect/page.tsx: help for opening VEASNA on another device. No sign-in needed.
import ConnectDevice from '@/components/connect/ConnectDevice';

export const metadata = { title: 'Connect another device · Veasna' };

export default function ConnectPage() {
  return <ConnectDevice />;
}
