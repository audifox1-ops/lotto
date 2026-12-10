'use client';

import { AppShell } from '@/components/AppShell';
import { DataProvider } from '@/components/DataProvider';

export default function Page() {
  return (
    <DataProvider>
      <AppShell />
    </DataProvider>
  );
}
