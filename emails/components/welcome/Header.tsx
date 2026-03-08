import { Section, Text } from '@react-email/components';
import * as React from 'react';
import { WelcomeEmailI18n } from '@emails/components/welcome/Locales';

/**
 * Header
 *
 * HOW IT WORKS:
 * Renders a centered, branded badge with uppercase tracking.
 *
 * WHY: Provides immediate visual confirmation of the email's origin (Wealth Brand).
 */
interface HeaderProps {
  i18n: WelcomeEmailI18n['header']; // WHY: Localization anchor.
}

export const Header = ({ i18n }: HeaderProps) => (
  <Section className="text-center pb-[24px]">
    <div className="inline-block px-[16px] py-[6px] bg-[#f3c6281a] border border-solid border-[#f3c62840] rounded-full mb-[24px]">
      <Text className="text-brandGold text-[11px] font-bold tracking-[0.1em] uppercase m-0">{i18n.badge}</Text>
    </div>
  </Section>
);
