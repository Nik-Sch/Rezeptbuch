import React, { Suspense } from 'react';
import '@mantine/core/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import '@mantine/carousel/styles.layer.css';
import '@mantine/lightbox/styles.layer.css';
import '@fontsource/montserrat-alternates/latin-500.css';
import '@fontsource/montserrat-alternates/latin-500-italic.css';
import '@fontsource/montserrat-alternates/latin-600.css';
import '@fontsource/montserrat-alternates/latin-600-italic.css';
import '@fontsource/montserrat-alternates/latin-700.css';
import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { cssVariablesResolver, theme } from './theme';
import { darkThemeColorSchemeManager } from './util/colorScheme';
import App from './App';
import logo from './static/logo-no-text.svg';
import { hydrateRoot, createRoot } from 'react-dom/client';
import { HelmetProvider } from 'react-helmet-async';

const container = document.getElementById('root');
const fallback = (
  <div
    style={{
      maxWidth: '90vw',
      maxHeight: '90vh',
      position: 'absolute',
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
    }}
  >
    <img src={logo} alt="loading" />
  </div>
);

const node = (
  <React.StrictMode>
    <MantineProvider
      theme={theme}
      cssVariablesResolver={cssVariablesResolver}
      colorSchemeManager={darkThemeColorSchemeManager()}
      defaultColorScheme="auto"
    >
      <ModalsProvider>
        <Notifications position="top-center" autoClose={5000} />
        <HelmetProvider>
          <Suspense fallback={fallback}>
            <App />
          </Suspense>
        </HelmetProvider>
      </ModalsProvider>
    </MantineProvider>
  </React.StrictMode>
);

if (container?.hasChildNodes()) {
  hydrateRoot(container, node);
} else {
  const root = createRoot(container!);
  root.render(node);
}
