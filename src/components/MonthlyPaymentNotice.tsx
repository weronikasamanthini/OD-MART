import React from 'react';

export interface MonthlyPaymentNoticeProps {
  forcePreview?: boolean;
  variant?: 'navbar' | 'dashboard';
}

/**
 * Service fee payment notice permanently disabled per user request
 */
export function getPaymentDueStatus(testDate?: Date, phoneOverride?: string): {
  isDue: boolean;
  isDismissed: boolean;
  todayStr: string;
  nextDueDateStr: string;
  dismissedUntilStr: string | null;
} {
  return {
    isDue: false,
    isDismissed: true,
    todayStr: '',
    nextDueDateStr: '',
    dismissedUntilStr: null,
  };
}

export const MonthlyPaymentNotice: React.FC<MonthlyPaymentNoticeProps> = () => {
  return null;
};
