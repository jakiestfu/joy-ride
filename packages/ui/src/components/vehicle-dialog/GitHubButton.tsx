import { GithubLogoIcon } from '@phosphor-icons/react';
import { Button } from '../ui/button';

export function GitHubButton() {
  return (
    <Button
      variant="outline"
      size="default"
      className="w-full justify-center"
      nativeButton={false}
      render={<a href="https://github.com/jakiestfu/joy-ride" target="_blank" rel="noreferrer" />}
    >
      <GithubLogoIcon aria-hidden="true" />
      GitHub
    </Button>
  );
}
