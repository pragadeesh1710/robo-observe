import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { HealthResponse } from './types/health';

const VALID_HEALTH: HealthResponse = {
  status: 'ok',
  app_env: 'local',
  db_dialect: 'sqlite',
  llm_provider: 'gemini',
  llm_ready: false,
  max_upload_mb: 150,
  storage_mode: 'local',
};

const DISCLAIMER = 'Historical Recording Snapshot — Not Live Robot Telemetry';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('App', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('always displays the persistent disclaimer and shows Connected with all seven fields when health succeeds', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(VALID_HEALTH)));

    render(
      <App
        healthOptions={{
          baseUrl: 'http://127.0.0.1:8000',
          offlineRetryMs: 60_000,
          healthyPollMs: 60_000,
        }}
      />,
    );

    expect(screen.getAllByText(DISCLAIMER).length).toBeGreaterThan(0);
    await waitFor(() => {
      expect(screen.getByTestId('backend-status')).toHaveTextContent('Connected');
    });

    expect(screen.getByText('app_env')).toBeInTheDocument();
    expect(screen.getByText('db_dialect')).toBeInTheDocument();
    expect(screen.getByText('llm_provider')).toBeInTheDocument();
    expect(screen.getByText('llm_ready')).toBeInTheDocument();
    expect(screen.getByText('max_upload_mb')).toBeInTheDocument();
    expect(screen.getByText('storage_mode')).toBeInTheDocument();
    expect(screen.getByText('150')).toBeInTheDocument();
    expect(screen.getByText('false')).toBeInTheDocument();
  });

  it('shows Offline and never Connected on network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    render(
      <App
        healthOptions={{
          baseUrl: 'http://127.0.0.1:8000',
          offlineRetryMs: 60_000,
          healthyPollMs: 60_000,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('backend-status')).toHaveTextContent('Offline');
    });

    expect(screen.getByTestId('backend-status')).not.toHaveTextContent('Connected');
    expect(
      screen.getByText(/Unable to reach the backend health endpoint/i),
    ).toBeInTheDocument();
  });

  it('shows Offline when backend returns an incomplete payload', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ status: 'ok' })));

    render(
      <App
        healthOptions={{
          baseUrl: 'http://127.0.0.1:8000',
          offlineRetryMs: 60_000,
          healthyPollMs: 60_000,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('backend-status')).toHaveTextContent('Offline');
    });

    expect(screen.getByText(/seven-field health contract/i)).toBeInTheDocument();
  });

  it('recovers from Offline to Connected when user clicks Check again', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse({ ...VALID_HEALTH, llm_ready: true }));
    vi.stubGlobal('fetch', fetchMock);

    const user = userEvent.setup();
    render(
      <App
        healthOptions={{
          baseUrl: 'http://127.0.0.1:8000',
          offlineRetryMs: 60_000,
          healthyPollMs: 60_000,
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('backend-status')).toHaveTextContent('Offline');
    });

    await user.click(screen.getByRole('button', { name: /Check again/i }));

    await waitFor(() => {
      expect(screen.getByTestId('backend-status')).toHaveTextContent('Connected');
    });
    expect(screen.getByText('true')).toBeInTheDocument();
  });

  it('automatically recovers from Offline to Connected on scheduled retry', async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(jsonResponse(VALID_HEALTH));
    vi.stubGlobal('fetch', fetchMock);

    render(
      <App
        healthOptions={{
          baseUrl: 'http://127.0.0.1:8000',
          offlineRetryMs: 5_000,
          healthyPollMs: 30_000,
        }}
      />,
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByTestId('backend-status')).toHaveTextContent('Offline');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });

    expect(screen.getByTestId('backend-status')).toHaveTextContent('Connected');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('renders the required application title Robotics Observability & Diagnostics', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(VALID_HEALTH)));

    render(<App />);

    expect(
      screen.getByRole('heading', { level: 1, name: /Robotics Observability & Diagnostics/i }),
    ).toBeInTheDocument();
  });

  it('renders the persistent historical recording disclaimer', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(VALID_HEALTH)));

    render(<App />);

    const disclaimers = screen.getAllByText(DISCLAIMER);
    expect(disclaimers.length).toBeGreaterThan(0);
    expect(disclaimers[0]).toBeInTheDocument();
  });
});
