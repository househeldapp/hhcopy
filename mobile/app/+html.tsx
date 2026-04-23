import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Desktop-only iPhone frame wrapper for Expo Web.
 * ≥768px: app root renders inside a 390×844 iPhone 16 e chrome.
 * <768px: no frame, app fills viewport normally.
 * Native iOS/Android builds do not load this file.
 */
const DESKTOP_FRAME_CSS = `
  @media (min-width: 768px) {
    html {
      background: #0f172a;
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
      height: calc(100vh - 40px);
      max-height: 980px;
      border-radius: 48px;
      overflow: hidden;
      box-shadow:
        0 25px 60px rgba(0, 0, 0, 0.5),
        inset 0 0 0 1px rgba(255, 255, 255, 0.04);
      position: relative;
      isolation: isolate;
      background: #ffffff;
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
