const DEV_API = 'http://10.0.2.2:3000/api/v1';
const DEV_WS  = 'ws://10.0.2.2:3000';

export const Config = {
  API_BASE_URL: DEV_API,
  WS_BASE_URL:  DEV_WS,
} as const;
