import mongoose from 'mongoose';
import Person from '../../models/Person.model';
import { getPerson } from './person.controller';
import { rbac } from '../../middleware/rbac.middleware';

test('la ficha de otra iglesia devuelve 404 y la cuenta vinculada se filtra por iglesia', async () => {
  const churchId = new mongoose.Types.ObjectId().toString();
  const foreignChurchId = new mongoose.Types.ObjectId().toString();
  const id = new mongoose.Types.ObjectId().toString();
  const populate = jest.fn().mockResolvedValue(null);
  const find = jest.spyOn(Person, 'findOne').mockReturnValue({ populate } as any);
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();

  await getPerson({ churchId, params: { id, churchId: foreignChurchId } } as any, res as any, next);

  expect(find).toHaveBeenCalledWith({ _id: id, churchId });
  expect(populate).toHaveBeenCalledWith(expect.objectContaining({ match: { churchId } }));
  expect(res.status).toHaveBeenCalledWith(404);
  expect(next).not.toHaveBeenCalled();
});

test('el visor no puede editar el directorio', () => {
  const next = jest.fn();
  rbac('persons', 'update')({ user: { role: 'VIEWER' } } as any, {} as any, next);
  expect(next).toHaveBeenCalledWith(expect.any(Error));
});
