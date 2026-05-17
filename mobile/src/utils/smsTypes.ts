export type SmsThreatType = 'safe' | 'otp' | 'phishing' | 'scam' | 'spam' | 'suspicious';
export type SmsSenderChannel =
  | 'private'
  | 'government'
  | 'service'
  | 'promotional'
  | 'transactional'
  | 'unknown';

export interface ClassifiedSms {
  id: string;
  sender: string;
  body: string;
  date: number;
  threatType: SmsThreatType;
  contentCategory: string;
  senderChannel: SmsSenderChannel;
  suffix: string | null;
  suffixLabel: string;
  riskScore: number;
  confidence: number;
  flags: string[];
  displayHeader: string;
}

export const THREAT_LABELS: Record<SmsThreatType, string> = {
  safe: 'Safe',
  otp: 'OTP / Verification',
  phishing: 'Phishing',
  scam: 'Scam',
  spam: 'Spam',
  suspicious: 'Suspicious',
};

export const CHANNEL_LABELS: Record<SmsSenderChannel, string> = {
  private: 'Private',
  government: 'Government',
  service: 'Service',
  promotional: 'Promotional',
  transactional: 'Transactional',
  unknown: 'Unknown',
};

export const SUFFIX_MEANINGS: Record<string, string> = {
  P: 'Promotional (DLT) / Private (phone)',
  T: 'Transactional',
  S: 'Service',
  G: 'Government',
  B: 'Business',
};
