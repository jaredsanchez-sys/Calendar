'use client';
import { useEffect } from 'react';
import { PROTOTYPE_BODY_HTML } from '@/lib/prototype-body';
import { initApp } from '@/lib/prototype';

export default function Page() {
  useEffect(() => {
    initApp();
  }, []);
  return <div dangerouslySetInnerHTML={{ __html: PROTOTYPE_BODY_HTML }} />;
}
