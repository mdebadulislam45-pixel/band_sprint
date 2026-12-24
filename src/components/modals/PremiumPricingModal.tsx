import React from 'react';
import { ALL_FEATURES_FREE } from '../../config/accessPolicy';

interface PremiumPricingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
  onSubscribeSuccess?: () => void;
}

/**
 * Dead pricing surface, kept only so old imports do not break.
 *
 * Everything is free right now (ALL_FEATURES_FREE). The previous
 * dormant sales copy (prices and tier claims for a paid plan that
 * does not exist) is removed rather than left behind the free flag.
 * If paid plans ever launch, build a new modal against the real
 * billing catalogue.
 */
export const PremiumPricingModal: React.FC<PremiumPricingModalProps> = () => {
  void ALL_FEATURES_FREE;
  return null;
};
