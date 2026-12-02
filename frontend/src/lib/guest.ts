// Without an account, pieces stay in this browser (piano/pieces/local.ts).
// Set by the AuthProvider once it knows who is there, before anything reads it.
let guest = false;

export const isGuest = () => guest;
export const setGuest = (value: boolean) => {
  guest = value;
};
