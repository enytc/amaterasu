import { Section, Text, Row, Column } from '@react-email/components';
import * as React from 'react';
import { WelcomeEmailI18n } from '@emails/components/welcome/Locales';

/**
 * Features
 *
 * HOW IT WORKS:
 * Maps an array of feature objects to a grid of card-like Sections.
 *
 * WHY: Educates the user on the primary value propositions (Security, AI, Rewards) via high-fidelity visual cards.
 */
interface FeaturesProps {
  i18n: WelcomeEmailI18n['features']; // WHY: Dependency on localized strings for global reach.
}

export const Features = ({ i18n }: FeaturesProps) => (
  <Section className="pb-[40px]">
    <Text className="text-brandTeal text-[12px] font-bold tracking-[0.1em] text-center uppercase mb-[24px]">{i18n.label}</Text>

    {[
      {
        icon: '🛡️',
        title: i18n.lock.title,
        prefix: i18n.lock.descriptionPrefix,
        highlight: i18n.lock.descriptionHighlight,
        suffix: i18n.lock.descriptionSuffix,
        highlightColor: 'text-brandGold',
      },
      {
        icon: '🤖',
        title: i18n.ai.title,
        prefix: i18n.ai.descriptionPrefix,
        highlight: i18n.ai.descriptionHighlight1,
        middle: i18n.ai.descriptionMiddle,
        highlight2: i18n.ai.descriptionHighlight2,
        suffix: i18n.ai.descriptionSuffix,
        highlightColor: 'text-brandTeal',
        highlightColor2: 'text-brandGold',
      },
      {
        icon: '💸',
        title: i18n.deposits.title,
        prefix: i18n.deposits.descriptionPrefix,
        highlight: i18n.deposits.descriptionHighlight1,
        middle: i18n.deposits.descriptionMiddle,
        highlight2: i18n.deposits.descriptionHighlight2,
        suffix: i18n.deposits.descriptionSuffix,
        highlightColor: 'text-brandTeal',
        highlightColor2: 'text-brandGold',
      },
      {
        icon: '🏠',
        title: i18n.wealth.title,
        description: i18n.wealth.description,
      },
    ].map((item, idx) => (
      <div key={idx} className="bg-[#ffffff08] border border-solid border-[#ffffff0f] rounded-[24px] p-[24px] mb-[16px]">
        <Row>
          <Column className="w-[64px] align-top">
            <div className="w-[44px] h-[44px] bg-[#ffffff0d] rounded-[12px] text-[20px] text-center leading-[44px]">{item.icon}</div>
          </Column>
          <Column>
            <Text className="text-white text-[18px] font-bold m-0 mb-[8px]">{item.title}</Text>
            <Text className="text-brandTextSecondary text-[15px] leading-[1.6] m-0">
              {item.prefix}
              {item.highlight && <span className={`${item.highlightColor} font-semibold`}> {item.highlight}</span>}
              {item.middle}
              {item.highlight2 && <span className={`${item.highlightColor2} font-semibold`}> {item.highlight2}</span>}
              {item.suffix}
              {item.description}
            </Text>
          </Column>
        </Row>
      </div>
    ))}
  </Section>
);
