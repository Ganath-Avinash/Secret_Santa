// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import About from '../../../src/features/about';

afterEach(cleanup);

describe('About', () => {
  it('names the AWS services and states the admin caveat', () => {
    render(<MemoryRouter><About /></MemoryRouter>);
    for (const s of ['Cognito', 'API Gateway', 'Lambda', 'DynamoDB', 'KMS']) {
      expect(screen.getAllByText(new RegExp(s)).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(/administrator access/)).toBeTruthy();
    expect(screen.getByText(/including the organiser|That includes the organiser/)).toBeTruthy();
  });
});
