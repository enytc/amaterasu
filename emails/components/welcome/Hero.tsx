import { Heading, Text, Section } from '@react-email/components';
import * as React from 'react';
import { WelcomeEmailI18n } from '@emails/components/welcome/Locales';

/**
 * Hero component for the Welcome email.
 */

interface HeroProps {
  userFirstname: string;
  i18n: WelcomeEmailI18n['hero'];
}

export const Hero = ({ userFirstname, i18n }: HeroProps) => (
  <Section className="text-center pb-[32px]">
    <Heading className="text-white text-[32px] font-extrabold leading-[1.2] m-0 mb-[20px]">
      {i18n.congratulations}, {userFirstname}! <br />
      <span className="text-brandGold">{i18n.journeyTitle}</span>
    </Heading>
    <Text className="text-brandTextSecondary text-[18px] leading-[1.7] max-w-[480px] mx-auto mb-[32px]">{i18n.description}</Text>
  </Section>
);
