import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: 'md' | 'sm';
  block?: boolean;
  loading?: boolean;
  /**
   * 버튼을 사용할 수 없는 이유. 화면에 보이지 않는 설명으로 연결되고 도구 설명으로도 표시되어,
   * 왜 누를 수 없는지 알 수 있습니다.
   */
  disabledReason?: string;
}

const variantClass: Record<ButtonVariant, string> = {
  primary: 'btn-primary',
  secondary: '',
  ghost: 'btn-ghost',
  danger: 'btn-danger',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  block,
  loading,
  disabled,
  disabledReason,
  className,
  children,
  title,
  ...rest
}: ButtonProps): React.JSX.Element {
  const isDisabled = Boolean(disabled || loading);
  const classes = [
    'btn',
    variantClass[variant],
    size === 'sm' ? 'btn-sm' : '',
    block ? 'btn-block' : '',
    className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button
      type="button"
      className={classes}
      disabled={isDisabled}
      title={title ?? (isDisabled ? disabledReason : undefined)}
      aria-describedby={rest['aria-describedby']}
      {...rest}
    >
      {loading && <span className="btn-spinner" aria-hidden="true" />}
      {children}
      {isDisabled && disabledReason && <span className="visually-hidden">{disabledReason}</span>}
    </button>
  );
}

export function IconButton({
  label,
  size = 'md',
  variant = 'ghost',
  className,
  children,
  ...rest
}: Omit<ButtonProps, 'block' | 'children'> & {
  label: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Button
      variant={variant}
      size={size}
      className={['btn-icon', className ?? ''].filter(Boolean).join(' ')}
      aria-label={label}
      title={label}
      {...rest}
    >
      {children}
    </Button>
  );
}
