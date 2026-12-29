/**
 * @fileoverview Mongo persistence of the paid ad removal: orders and payments, apart from the
 * account document, so that deleting an account's data does not lose what was paid.
 * @module services/AdFreeStore
 */
import mongoose from "mongoose";
import { COLLECTIONS } from "../constants";
import type { AdFreeOrder, ProviderPayment, StoredPayment } from "./adFreeRules";

export interface AdFreeStorage {
  createOrder(order: AdFreeOrder): Promise<void>;
  setProviderRef(orderId: string, providerRef: string): Promise<void>;
  closeOrder(orderId: string, at: Date): Promise<void>;
  /** Remembers a payment of a crypto invoice. */
  addPaymentRef(orderId: string, paymentId: string): Promise<void>;
  findOrder(orderId: string): Promise<AdFreeOrder | null>;
  findOrderByRef(providerRef: string): Promise<AdFreeOrder | null>;
  ordersSince(uid: string, since: Date): Promise<AdFreeOrder[]>;
  /** Writes the provider's current word on a payment. The approval date is only ever set once. */
  savePayment(payment: ProviderPayment, order: AdFreeOrder): Promise<void>;
  findPayment(id: string): Promise<StoredPayment | null>;
  payments(uid: string): Promise<StoredPayment[]>;
  /** Every account with a payment that counts. */
  payers(): Promise<string[]>;
}

const toPayment = ({ _id, ...rest }: any): StoredPayment => ({ id: _id, ...rest });

export class AdFreeStore implements AdFreeStorage {
  private indexes: Promise<unknown> | null = null;

  private orders() {
    return mongoose.connection.db.collection<any>(COLLECTIONS.AD_FREE_ORDERS);
  }

  private paymentDocs() {
    return mongoose.connection.db.collection<any>(COLLECTIONS.AD_FREE_PAYMENTS);
  }

  private ensureIndexes(): Promise<unknown> {
    this.indexes ??= Promise.all([
      this.orders().createIndex({ uid: 1, createdAt: -1 }),
      this.orders().createIndex({ providerRef: 1 }),
      this.paymentDocs().createIndex({ uid: 1 }),
    ]).catch((error) => {
      this.indexes = null;
      throw error;
    });
    return this.indexes;
  }

  async createOrder(order: AdFreeOrder): Promise<void> {
    await this.ensureIndexes();
    await this.orders().insertOne(order);
  }

  async setProviderRef(orderId: string, providerRef: string): Promise<void> {
    await this.orders().updateOne({ _id: orderId }, { $set: { providerRef } });
  }

  async closeOrder(orderId: string, at: Date): Promise<void> {
    await this.orders().updateOne({ _id: orderId }, { $set: { closedAt: at } });
  }

  async addPaymentRef(orderId: string, paymentId: string): Promise<void> {
    await this.orders().updateOne({ _id: orderId }, { $addToSet: { paymentRefs: paymentId } });
  }

  findOrder(orderId: string): Promise<AdFreeOrder | null> {
    return this.orders().findOne({ _id: orderId });
  }

  findOrderByRef(providerRef: string): Promise<AdFreeOrder | null> {
    return this.orders().findOne({ providerRef });
  }

  ordersSince(uid: string, since: Date): Promise<AdFreeOrder[]> {
    return this.orders()
      .find({ uid, createdAt: { $gte: since } })
      .sort({ createdAt: -1 })
      .toArray();
  }

  async savePayment(payment: ProviderPayment, order: AdFreeOrder): Promise<void> {
    const { id, approvedAt, status, ...facts } = payment;
    await this.paymentDocs().updateOne(
      { _id: id },
      { $set: { ...facts, status, uid: order.uid, months: order.months }, $setOnInsert: { approvedAt: null } },
      { upsert: true }
    );
    if (status === "approved") {
      await this.paymentDocs().updateOne({ _id: id, approvedAt: null }, { $set: { approvedAt: approvedAt ?? new Date() } });
    }
  }

  async findPayment(id: string): Promise<StoredPayment | null> {
    const doc = await this.paymentDocs().findOne({ _id: id });
    return doc && toPayment(doc);
  }

  async payments(uid: string): Promise<StoredPayment[]> {
    return (await this.paymentDocs().find({ uid }).toArray()).map(toPayment);
  }

  payers(): Promise<string[]> {
    return this.paymentDocs().distinct("uid", { status: "approved" });
  }
}
