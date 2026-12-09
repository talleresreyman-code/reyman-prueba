-- Carga: orden puesto a mano arrastrando los trabajos en la barra de tiempo (1 = primero). null = automático
ALTER TABLE plan_ot ADD COLUMN IF NOT EXISTS orden int;
