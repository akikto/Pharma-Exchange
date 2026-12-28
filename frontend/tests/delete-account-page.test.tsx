import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@/i18n';
import { DeleteAccountPage } from '@/features/profile/delete-account-page';
import { useAuthStore } from '@/stores/auth-store';
import type { User } from '@/types';

const user: User = { id: 'u1', email: 'a@example.com', firstName: 'Asha', lastName: 'Roy', role: 'USER', hasPassword: true };
const deleteAccount = vi.fn();

function renderPage(current: User | null) {
  useAuthStore.setState({ user: current, isAuthenticated: current !== null, deleteAccount });
  render(
    <MemoryRouter initialEntries={['/delete-account']}>
      <Routes>
        <Route path="/delete-account" element={<DeleteAccountPage />} />
        <Route path="/login" element={<p>Login page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('DeleteAccountPage', () => {
  beforeEach(() => { deleteAccount.mockReset().mockResolvedValue(undefined); });

  it('explains deletion to visitors who are not signed in', () => {
    renderPage(null);
    expect(screen.getByRole('heading', { name: 'Delete account' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(screen.queryByTestId('delete-account-submit')).not.toBeInTheDocument();
  });

  it('deletes only after the word is typed, then leaves', async () => {
    renderPage(user);
    const submit = screen.getByTestId('delete-account-submit');
    fireEvent.change(screen.getByLabelText('Your password'), { target: { value: 'secret' } });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'delete' } });
    fireEvent.click(submit);
    await waitFor(() => expect(screen.getByText('Login page')).toBeInTheDocument());
    expect(deleteAccount).toHaveBeenCalledWith('secret');
  });

  it('shows why the server refused and stays on the page', async () => {
    deleteAccount.mockRejectedValue(new Error('Finish your open orders'));
    renderPage({ ...user, hasPassword: false });
    expect(screen.queryByLabelText('Your password')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Type DELETE to confirm'), { target: { value: 'DELETE' } });
    fireEvent.click(screen.getByTestId('delete-account-submit'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Finish your open orders');
    expect(deleteAccount).toHaveBeenCalledWith(undefined);
  });
});
