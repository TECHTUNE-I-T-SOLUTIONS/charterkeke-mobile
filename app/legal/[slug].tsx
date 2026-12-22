import React from 'react';
import { useLocalSearchParams } from 'expo-router';
import { LegalDocumentScreen } from '@/components/LegalDocumentScreen';

const TITLES: Record<string, string> = {
  terms: 'Terms of Use',
  privacy: 'Privacy Policy',
  cookies: 'Cookie Policy',
  'user-agreement': 'User Agreement',
};

export default function LegalSlugScreen() {
  const params = useLocalSearchParams<{ slug?: string }>();
  const slug = String(params.slug || 'terms').toLowerCase();
  return <LegalDocumentScreen slug={slug} title={TITLES[slug] || 'Legal Document'} />;
}
