import { Section, Text, Hr, Link } from '@react-email/components';
import * as React from 'react';
import { BRAND_COLORS, COMMON_STYLES } from '@emails/components/welcome/Constants';
import { WelcomeEmailI18n } from '@emails/components/welcome/Locales';

/**
 * Footer
 *
 * HOW IT WORKS:
 * Renders copyright notices, legal disclaimers, and social links using inline styles for legacy email client compatibility.
 *
 * WHY: Ensures legal compliance and provides secondary navigation to social presence.
 */
interface FooterProps {
  i18n: WelcomeEmailI18n['footer']; // WHY: Localization anchor.
}

export const Footer = ({ i18n }: FooterProps) => (
  <Section style={footerSection}>
    <Hr style={COMMON_STYLES.hr} />
    <Text style={footerText}>
      {i18n.copyright}
      <br />
      {i18n.builtFor}
    </Text>
    <div style={footerLinks}>
      <Link href="https://wealth.enytc.com" style={footerLink}>
        {i18n.website}
      </Link>
      <span style={separator}> &bull; </span>
      <Link href="https://linkedin.com/company/enytc" style={footerLink}>
        {i18n.linkedin}
      </Link>
    </div>
  </Section>
);

const footerSection = {
  textAlign: 'center' as const,
  paddingBottom: '40px',
};

const footerText = {
  fontSize: '12px',
  lineHeight: '20px',
  color: BRAND_COLORS.textMuted,
  margin: '0 0 16px',
};

const footerLinks = {
  fontSize: '12px',
  color: BRAND_COLORS.textMuted,
};

const footerLink = {
  color: BRAND_COLORS.teal,
  textDecoration: 'none',
  fontWeight: '600',
};

const separator = {
  color: BRAND_COLORS.textMuted,
  margin: '0 8px',
};
