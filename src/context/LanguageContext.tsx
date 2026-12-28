import React, { createContext, useContext, useState } from 'react';
import { Language, translations, TranslationKey } from '../utils/translations';

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  toggleLanguage: () => void;
  t: (key: TranslationKey, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    try {
      const saved = localStorage.getItem('sahanya_pos_language');
      if (saved === 'en' || saved === 'si') return saved;
    } catch {
      // fallback
    }
    return 'si';
  });

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
    try {
      localStorage.setItem('sahanya_pos_language', lang);
    } catch {
      // fallback
    }
  };

  const toggleLanguage = () => {
    const next = language === 'si' ? 'en' : 'si';
    setLanguage(next);
  };

  const t = (key: TranslationKey, fallback?: string): string => {
    const langDict = translations[language];
    return (langDict && langDict[key]) || fallback || key;
  };

  return (
    <LanguageContext.Provider value={{ language, setLanguage, toggleLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = (): LanguageContextType => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};
