const reasons = new Set([
 'Finish your current chapter together before starting another book.',
 'Your host can help with this.',
 'Please accept our house rules and confirm you are 18 or over.',
 'Enter a book title and an author, up to 500 characters each.',
 'You can add up to 50 new books per day. Try again tomorrow.',
 'Choose a supported US city and state.',
 'Choose a supported city before listing this club.',
 'A lovely tie. Host, pick the next chapter.',
 'Pick one of the leading books.',
 'Pick two to four books and a future closing time.',
 'Choose a shelf for this book.',
]);

// A bookmark that can't be posted has to say what to change.
const bookmarkReasons = new Map([
 ['Spill about the book, never personal information or the club.','Keep it about the book. Leave out friends’ names and contact details.'],
 ['Let this sip settle for a moment.','That’s a lot of bookmarks at once. Wait a minute, then post this one.'],
 ['Check your display name and try again.','Your name changed. Close this club, open it again, then post.'],
 ['Choose a page in this book.','Choose a page in this book.'],
 ['This conversation is unavailable or sealed.','This conversation isn’t open to you right now. Your words are still here.'],
 ['This conversation is unavailable.','This isn’t in your bookmarks anymore. Go back to Bookmarks to see what’s there.'],
 ['Start a fresh take.','This conversation is full. Leave a new bookmark instead.'],
 ['Update Bookish to leave a bookmark under your name.','Update Bookish to leave a bookmark under your name.'],
]);

export function clubError(status:number, message:unknown):string {
 if (typeof message==='string' && bookmarkReasons.has(message)) return bookmarkReasons.get(message)!;
 if (typeof message==='string' && reasons.has(message)) return message;
 if (message==='Choose valid book metadata.' || message==='Choose valid book pages, year, and cover metadata.')
  return 'Check the book details or add it by title and author.';
 if ([0,408,502,503,504].includes(status)) return 'Check your connection and try again.';
 if (status===403) return 'You don’t have permission to make this change.';
 return 'We couldn’t save that change. Try again in a moment.';
}
