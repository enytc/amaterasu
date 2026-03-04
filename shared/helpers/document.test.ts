import { describe, it, expect } from '@jest/globals';
import { documentUtils, getDocumentConfig, cleanDocument } from '@shared/helpers/document';

/**
 * Unit tests for the shared document helper utility.
 *
 * This test suite provides rigorous, battle-tested coverage for document
 * validation (CPF, SSN), formatting, and cleaning. It ensures that edge
 * cases, such as malformed inputs, repeated digits, and specific country
 * rules (e.g., invalid SSN blocks) are correctly handled.
 */
describe('Document Helper Utility', () => {
  describe('cleanDocument', () => {
    it('should remove all non-numeric characters from a string', () => {
      expect(cleanDocument('123.456.789-00')).toBe('12345678900');
      expect(cleanDocument('123-45-6789')).toBe('123456789');
      expect(cleanDocument('A1B2C3D4')).toBe('1234');
      expect(cleanDocument('   1 2 3   ')).toBe('123');
      expect(cleanDocument('!@#$%^&*()_+')).toBe('');
    });

    it('should handle empty strings and numeric-only strings correctly', () => {
      expect(cleanDocument('')).toBe('');
      expect(cleanDocument('123456')).toBe('123456');
    });
  });

  describe('getDocumentConfig', () => {
    it('should return the correct configuration for CPF', () => {
      const config = getDocumentConfig('CPF');
      expect(config).toBeDefined();
      expect(config.placeholder).toBe('000.000.000-00');
      expect(config.mask).toBe('___.___.___-__');
      expect(typeof config.format).toBe('function');
      expect(typeof config.validate).toBe('function');
    });

    it('should return the correct configuration for SSN', () => {
      const config = getDocumentConfig('SSN');
      expect(config).toBeDefined();
      expect(config.placeholder).toBe('000-00-0000');
      expect(config.mask).toBe('___-__-____');
      expect(typeof config.format).toBe('function');
      expect(typeof config.validate).toBe('function');
    });
  });

  describe('CPF Configuration (documentUtils.CPF)', () => {
    const config = documentUtils['CPF'];

    describe('validate', () => {
      it('should return true for valid CPFs', () => {
        // Known valid CPFs generated for testing
        expect(config.validate('52998224725')).toBe(true);
      });

      it('should return true for valid CPFs with formatting', () => {
        expect(config.validate('529.982.247-25')).toBe(true);
      });

      it('should return false for invalid CPFs (wrong checksum)', () => {
        expect(config.validate('52998224720')).toBe(false); // Last digit wrong
        expect(config.validate('52998224025')).toBe(false); // Penultimate digit wrong
      });

      it('should return false for CPFs with invalid lengths', () => {
        expect(config.validate('1234567890')).toBe(false); // 10 digits
        expect(config.validate('123456789012')).toBe(false); // 12 digits
      });

      it('should return false for CPFs with all identical digits (edge case rule)', () => {
        expect(config.validate('00000000000')).toBe(false);
        expect(config.validate('11111111111')).toBe(false);
        expect(config.validate('99999999999')).toBe(false);
      });

      it('should return false for empty or non-numeric strings', () => {
        expect(config.validate('')).toBe(false);
        expect(config.validate('ABCDEFGHIJK')).toBe(false);
      });
    });

    describe('format', () => {
      it('should format a partial CPF (1-3 digits)', () => {
        expect(config.format('12')).toBe('12');
        expect(config.format('123')).toBe('123');
      });

      it('should format a partial CPF (4-6 digits)', () => {
        expect(config.format('1234')).toBe('123.4');
        expect(config.format('123456')).toBe('123.456');
      });

      it('should format a partial CPF (7-9 digits)', () => {
        expect(config.format('1234567')).toBe('123.456.7');
        expect(config.format('123456789')).toBe('123.456.789');
      });

      it('should format a full CPF (10-11 digits)', () => {
        expect(config.format('1234567890')).toBe('123.456.789-0');
        expect(config.format('12345678901')).toBe('123.456.789-01');
      });

      it('should strip extra digits beyond 11', () => {
        expect(config.format('123456789012345')).toBe('123.456.789-01');
      });

      it('should strip non-numeric characters before formatting', () => {
        expect(config.format('1A2B3C4D5E6F7G8H9I0J1')).toBe('123.456.789-01');
      });
    });
  });

  describe('SSN Configuration (documentUtils.SSN)', () => {
    const config = documentUtils['SSN'];

    describe('validate', () => {
      it('should return true for a valid SSN', () => {
        // Standard valid SSN (Area not 000, 666, 900+; Group not 00; Serial not 0000)
        expect(config.validate('123456789')).toBe(true);
        expect(config.validate('899999999')).toBe(true);
      });

      it('should return true for a valid SSN with formatting', () => {
        expect(config.validate('123-45-6789')).toBe(true);
      });

      it('should return false for SSNs with invalid lengths', () => {
        expect(config.validate('12345678')).toBe(false); // 8 digits
        expect(config.validate('1234567890')).toBe(false); // 10 digits
      });

      it('should return false if area number is invalid (000, 666, >= 900)', () => {
        expect(config.validate('000456789')).toBe(false);
        expect(config.validate('666456789')).toBe(false);
        expect(config.validate('900456789')).toBe(false);
        expect(config.validate('999456789')).toBe(false);
      });

      it('should return false if group number is invalid (00)', () => {
        expect(config.validate('123006789')).toBe(false);
      });

      it('should return false if serial number is invalid (0000)', () => {
        expect(config.validate('123450000')).toBe(false);
      });

      it('should return false for empty or non-numeric strings', () => {
        expect(config.validate('')).toBe(false);
        expect(config.validate('ABCDEFGHI')).toBe(false);
      });
    });

    describe('format', () => {
      it('should format a partial SSN (1-3 digits)', () => {
        expect(config.format('12')).toBe('12');
        expect(config.format('123')).toBe('123');
      });

      it('should format a partial SSN (4-5 digits)', () => {
        expect(config.format('1234')).toBe('123-4');
        expect(config.format('12345')).toBe('123-45');
      });

      it('should format a full SSN (6-9 digits)', () => {
        expect(config.format('123456')).toBe('123-45-6');
        expect(config.format('123456789')).toBe('123-45-6789');
      });

      it('should strip extra digits beyond 9', () => {
        expect(config.format('1234567890123')).toBe('123-45-6789');
      });

      it('should strip non-numeric characters before formatting', () => {
        expect(config.format('1A2B3C4D5E6F7G8H9')).toBe('123-45-6789');
      });
    });
  });
});
