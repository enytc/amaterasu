import { Body, Button, Container, Head, Html, Preview, Section, Text, Tailwind } from '@react-email/components';
import * as React from 'react';
import { Header } from '@emails/components/welcome/Header';
import { Hero } from '@emails/components/welcome/Hero';
import { Features } from '@emails/components/welcome/Features';
import { Footer } from '@emails/components/welcome/Footer';
import { WelcomeEmailI18n, defaultI18n } from '@emails/components/welcome/Locales';

/**
 * WelcomeEmail
 *
 * A high-fidelity, production-ready welcome email template for the Wealth ecosystem.
 *
 * HOW IT WORKS:
 * 1. Uses '@react-email/components' to define a cross-client compatible HTML structure.
 * 2. Implements a responsive layout via the 'Tailwind' component with custom brand tokens.
 * 3. Leverages localized props to provide a personalized experience for global users.
 *
 * WHY IT WAS IMPLEMENTED THIS WAY:
 * **Component-Driven Design:** By breaking the email into sub-components (Header, Hero, Features, Footer), we ensure reusable design tokens and easier maintenance.
 * **Visual Excellence:** The custom Tailwind config anchors the email design to the core Wealth brand identity (Gold/Teal/Dark).
 */

interface WelcomeEmailProps {
  userFirstname?: string; // WHY: Personalization token for high engagement.
  header?: WelcomeEmailI18n['header'];
  hero?: WelcomeEmailI18n['hero'];
  features?: WelcomeEmailI18n['features'];
  cta?: WelcomeEmailI18n['cta']; // WHY: Direct link to the main product dashboard.
  closing?: WelcomeEmailI18n['closing'];
  footer?: WelcomeEmailI18n['footer'];
  preview?: string; // WHY: Subject line preview text to improve open rates.
}

export const WelcomeEmail = ({
  userFirstname = 'Adventurer',
  header = defaultI18n.header,
  hero = defaultI18n.hero,
  features = defaultI18n.features,
  cta = defaultI18n.cta,
  closing = defaultI18n.closing,
  footer = defaultI18n.footer,
  preview = defaultI18n.preview,
}: WelcomeEmailProps) => (
  <Html>
    <Head />
    <Preview>{preview}</Preview>
    <Tailwind
      config={{
        theme: {
          extend: {
            colors: {
              brandBg: '#1a1d1c',
              brandGold: '#f3c628',
              brandTeal: '#42a896',
              brandTextSecondary: '#9ca3a0',
              brandTextMuted: '#6b7572',
            },
          },
        },
      }}
    >
      <Body className="bg-brandBg my-auto mx-auto font-sans text-white">
        <Container className="border border-solid border-[#ffffff1a] rounded my-[40px] mx-auto p-[20px] max-w-[600px] w-full">
          {/* Header with badge */}
          <Header i18n={header} />

          {/* Hero section with welcome message */}
          <Hero userFirstname={userFirstname} i18n={hero} />

          {/* Feature cards for next steps */}
          <Features i18n={features} />

          {/* Call to action button */}
          <Section className="text-center pb-[48px]">
            <Button
              className="bg-brandGold rounded-[14px] text-brandBg text-[15px] font-bold no-underline text-center inline-block px-[32px] py-[16px]"
              href="https://wealth.enytc.com/dashboard"
            >
              {cta.button}
            </Button>
            <Text className="text-[13px] text-brandTextMuted mt-[16px]">{cta.note}</Text>
          </Section>

          {/* Final Warm Note */}
          <Section className="text-center pb-[32px]">
            <Text className="text-brandTextSecondary text-[16px] leading-[1.6] mb-[24px]">{closing.message}</Text>
            <Text className="text-white text-[16px] m-0">
              {closing.signature}
              <br />
              <strong>{closing.team}</strong>
            </Text>
          </Section>

          {/* Footer with copyright and links */}
          <Footer i18n={footer} />
        </Container>
      </Body>
    </Tailwind>
  </Html>
);

export default WelcomeEmail;
