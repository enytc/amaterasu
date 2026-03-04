import { Body, Button, Container, Head, Html, Preview, Section, Text, Tailwind } from '@react-email/components';
import * as React from 'react';
import { Header } from '@emails/components/welcome/Header';
import { Hero } from '@emails/components/welcome/Hero';
import { Features } from '@emails/components/welcome/Features';
import { Footer } from '@emails/components/welcome/Footer';
import { WelcomeEmailI18n, defaultI18n } from '@emails/components/welcome/Locales';

/**
 * WelcomeEmail Component
 *
 * A high-fidelity, production-ready welcome email template for the Wealth ecosystem.
 * Responsive design using React Email Tailwind component.
 */

interface WelcomeEmailProps {
  userFirstname?: string;
  header?: WelcomeEmailI18n['header'];
  hero?: WelcomeEmailI18n['hero'];
  features?: WelcomeEmailI18n['features'];
  cta?: WelcomeEmailI18n['cta'];
  closing?: WelcomeEmailI18n['closing'];
  footer?: WelcomeEmailI18n['footer'];
  preview?: string;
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
