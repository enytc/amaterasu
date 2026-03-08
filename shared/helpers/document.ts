/**
 * Utility for handling document types like SSN (USA) and CPF (Brazil).
 * Includes functions for placeholders, formatting, validation, and masking.
 */

export type DocumentType = 'SSN' | 'CPF';

interface DocumentConfig {
  placeholder: string;
  mask: string;
  format: (value: string) => string;
  validate: (value: string) => boolean;
}

/**
 * Validates a CPF (Brazilian Tax ID) using the checksum algorithm.
 */
const validateCPF = (cpf: string): boolean => {
  const cleanCPF = cpf.replace(/\D/g, '');

  if (cleanCPF.length !== 11 || /^(\d)\1+$/.test(cleanCPF)) {
    return false;
  }

  let sum = 0;
  let remainder;

  for (let i = 1; i <= 9; i++) {
    sum = sum + parseInt(cleanCPF.substring(i - 1, i)) * (11 - i);
  }

  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(cleanCPF.substring(9, 10))) return false;

  sum = 0;
  for (let i = 1; i <= 10; i++) {
    sum = sum + parseInt(cleanCPF.substring(i - 1, i)) * (12 - i);
  }

  remainder = (sum * 10) % 11;
  if (remainder === 10 || remainder === 11) remainder = 0;
  if (remainder !== parseInt(cleanCPF.substring(10, 11))) return false;

  return true;
};

/**
 * Validates a SSN (USA Social Security Number) format.
 * Basic validation: 9 digits, not starting with 000, 666, or 900-999.
 */
const validateSSN = (ssn: string): boolean => {
  const cleanSSN = ssn.replace(/\D/g, '');
  if (cleanSSN.length !== 9) return false;

  const area = parseInt(cleanSSN.substring(0, 3));
  const group = parseInt(cleanSSN.substring(3, 5));
  const serial = parseInt(cleanSSN.substring(5, 9));

  if (area === 0 || area === 666 || area >= 900) return false;
  if (group === 0 || serial === 0) return false;

  return true;
};

/**
 * documentUtils
 *
 * Centralized configuration registry for regional identity documents.
 * Covers SSN (USA) and CPF (Brazil).
 */
export const documentUtils: Record<DocumentType, DocumentConfig> = {
  SSN: {
    placeholder: '000-00-0000',
    mask: '___-__-____',
    /**
     * formatSSN
     * HOW: Strips non-digits and applies the standard 'xxx-xx-xxxx' pattern.
     */
    format: (value: string): string => {
      const v = value.replace(/\D/g, '').slice(0, 9);
      if (v.length <= 3) return v;
      if (v.length <= 5) return `${v.slice(0, 3)}-${v.slice(3)}`;
      return `${v.slice(0, 3)}-${v.slice(3, 5)}-${v.slice(5)}`;
    },
    validate: validateSSN,
  },
  CPF: {
    placeholder: '000.000.000-00',
    mask: '___.___.___-__',
    /**
     * formatCPF
     * HOW: Strips non-digits and applies the standard 'xxx.xxx.xxx-xx' pattern.
     */
    format: (value: string): string => {
      const v = value.replace(/\D/g, '').slice(0, 11);
      if (v.length <= 3) return v;
      if (v.length <= 6) return `${v.slice(0, 3)}.${v.slice(3)}`;
      if (v.length <= 9) return `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6)}`;
      return `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9)}`;
    },
    validate: validateCPF,
  },
};

/**
 * getDocumentConfig
 * WHY: High-level accessor to retrieve document behavior based on the identified document type.
 */
export const getDocumentConfig = (type: DocumentType): DocumentConfig => {
  return documentUtils[type];
};

/**
 * cleanDocument
 * WHY: Sanitization helper to remove formatting junk before persisting to the database.
 */
export const cleanDocument = (value: string): string => {
  return value.replace(/\D/g, '');
};
