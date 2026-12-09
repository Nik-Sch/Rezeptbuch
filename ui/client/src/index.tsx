import React, { Suspense } from 'react';
import '@mantine/core/styles.layer.css';
import '@mantine/notifications/styles.layer.css';
import '@mantine/carousel/styles.layer.css';
import '@mantine/lightbox/styles.layer.css';
import './index.css';
// unlayered, so it wins over Mantine's layered styles while both are loaded
import '@blueprintjs/core/lib/css/blueprint.css';
import '@blueprintjs/icons/lib/css/blueprint-icons.css';
import { MantineProvider } from '@mantine/core';
import { ModalsProvider } from '@mantine/modals';
import { Notifications } from '@mantine/notifications';
import { theme } from './theme';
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
