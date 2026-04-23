import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Desktop-only iPhone frame wrapper for Expo Web.
 * ≥768px: app root renders inside a 390×844 iPhone 14 chrome.
 * <768px: no frame, app fills viewport normally.
 * Native iOS/Android builds do not load this file.
 */
const DESKTOP_FRAME_CSS = `
  @media (min-width: 768px) {
    html {
      background: radial-gradient(ellipse at top, #1e293b 0%, #0f172a 70%);
      height: 100%;
    }
    body {
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 40px 20px;
      box-sizing: border-box;
      margin: 0;
    }
    #root {
      width: 390px;
      height: min(844px, calc(100vh - 80px));
      border: 14px solid #0a0a0a;
      border-radius: 54px;
      overflow: hidden;
      box-shadow:
        0 40px 100px rgba(0, 0, 0, 0.6),
        inset 0 0 0 1px rgba(255, 255, 255, 0.05);
      position: relative;
      isolation: isolate;
      background: #ffffff;
    }
    #root::before {
      content: '';
      position: absolute;
      top: 12px;
      left: 50%;
      transform: translateX(-50%);
      width: 120px;
      height: 32px;
      background: #000;
      border-radius: 20px;
      z-index: 9999;
      pointer-events: none;
    }
  }
`;

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <ScrollViewStyleReset />
        <style
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: DESKTOP_FRAME_CSS }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
